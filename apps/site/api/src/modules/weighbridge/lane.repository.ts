import { randomBytes } from 'node:crypto'
import { prisma } from '../../config/prisma'
import { hashPassword } from '../../lib/password'
import { Prisma } from '../../generated/prisma/client'
import type { TruckOnWeighbridge } from '../../types/controller'

/** Phases in which a session holds the lane for its card. */
export const OPEN_PHASES = ['ENTRY_ALLOWED', 'TAP1_VERIFIED', 'CAPTURED']

/** Weighed but failed CCTV: the truck stays on the bridge and the lane is held until a manager decides. */
export const CCTV_HOLD = 'CCTV_HOLD'

/** A weight broke a limit and was not saved: the lane is held until a manager or a security card decides. */
export const LIMIT_HOLD = 'LIMIT_HOLD'

export const HOLD_PHASES = [CCTV_HOLD, LIMIT_HOLD]

/** Phases of a truck let in whose weight is not saved yet; it may still be on the bridge after a timeout. */
export const UNWEIGHED_PHASES = ['ENTRY_ALLOWED', 'TAP1_VERIFIED', 'FAULT']

/** Phases while the kiosk records a weight, before the exit barrier opens. */
export const RECORDING_PHASES = ['CAPTURED', 'COMMITTED']

/** Longer than a kiosk takes to record a weight; an older recording phase is left over from a crash. */
const RECORDING_MS = 60_000

export const isRecording = (row: { phase: string; updatedAt: Date }, now: Date) =>
  RECORDING_PHASES.includes(row.phase) && now.getTime() - row.updatedAt.getTime() < RECORDING_MS

export default {
  lane(lane: string) {
    return prisma.wbLane.findUnique({
      where: { lane },
    })
  },

  /** The truck holding each lane now: an open, unexpired session or a hold. */
  async holders(now: Date): Promise<TruckOnWeighbridge[]> {
    const lanes = await prisma.wbLane.findMany({
      where: {
        registrationId: { not: null },
        OR: [
          {
            phase: { in: HOLD_PHASES },
          },
          {
            phase: { in: OPEN_PHASES },
            expiresAt: { gt: now },
          },
        ],
      },
    })

    const registrations = await prisma.registration.findMany({
      where: {
        id: {
          in: lanes.flatMap((lane) => (lane.registrationId ? [lane.registrationId] : [])),
        },
      },
      select: {
        id: true,
        number: true,
        plateNumber: true,
        stageCode: true,
      },
    })

    return lanes.flatMap((lane) => {
      const registration = registrations.find((row) => row.id === lane.registrationId)

      return registration
        ? [
            {
              usage: lane.lane,
              tapId: null,
              tappedAt: lane.tap1At ?? lane.updatedAt,
              registrationId: registration.id,
              registrationNumber: registration.number,
              plateNumber: registration.plateNumber,
              stageCode: registration.stageCode,
              lanePhase: lane.phase,
            },
          ]
        : []
    })
  },

  /** Takes the lane for a card unless another card holds an open, unexpired session. False when busy. */
  async claim(
    lane: string,
    session: { registrationId: string; cardNumber: string; step: string; expiresAt: Date },
    phase: string,
    now: Date,
    enteredAt = now,
  ): Promise<boolean> {
    await prisma.wbLane
      .create({
        data: { lane },
      })
      .catch((error: unknown) => {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'))
          throw error
      })

    const { count } = await prisma.wbLane.updateMany({
      where: {
        lane,
        phase: { notIn: HOLD_PHASES },
        // A weight being recorded keeps the lane, also from a second read of its own card.
        NOT: {
          phase: { in: RECORDING_PHASES },
          updatedAt: {
            gt: new Date(now.getTime() - RECORDING_MS),
          },
        },
        OR: [
          {
            phase: { notIn: OPEN_PHASES },
          },
          { expiresAt: null },
          {
            expiresAt: { lt: now },
          },
          { cardNumber: session.cardNumber },
        ],
      },
      data: {
        ...session,
        phase,
        tap1At: enteredAt,
        weighingNumber: null,
        weightKg: null,
        netKg: null,
        message: null,
      },
    })

    return count === 1
  },

  /** Moves an open session of this card from one phase to the next; false when it was not there. */
  async move(
    lane: string,
    cardNumber: string,
    from: string,
    to: string,
    data: Prisma.WbLaneUpdateManyMutationInput = {},
  ): Promise<boolean> {
    const { count } = await prisma.wbLane.updateMany({
      where: {
        lane,
        cardNumber,
        phase: from,
      },
      data: {
        ...data,
        phase: to,
      },
    })

    return count === 1
  },

  /** Another lane this card holds now (an open session or a hold); null when none. */
  cardOnOtherLane(cardNumber: string, lane: string, now: Date) {
    return prisma.wbLane.findFirst({
      where: {
        cardNumber,
        lane: { not: lane },
        OR: [
          {
            phase: { in: OPEN_PHASES },
            expiresAt: { gt: now },
          },
          {
            phase: { in: HOLD_PHASES },
          },
        ],
      },
      select: { lane: true },
    })
  },
  /** True while the registration still waits at its WB stage for a manager's CCTV decision. */
  async awaitsCctvDecision(registrationId: string) {
    const registration = await prisma.registration.findUnique({
      where: { id: registrationId },
      select: {
        status: true,
        stageCode: true,
        cctvValidation: true,
        cctvValidationOut: true,
        cctvOverrideApproved: true,
      },
    })

    if (
      !registration ||
      !['ACTIVE', 'ON_HOLD'].includes(registration.status) ||
      registration.cctvOverrideApproved
    )
      return false

    const stage = registration.stageCode.trim().toLowerCase()

    return stage === 'wb_out'
      ? registration.cctvValidationOut === false
      : stage === 'wb_in' && registration.cctvValidation === false
  },

  /** Ends a hold of this registration (a CCTV hold unless `from` says otherwise); null when no lane held it. */
  async releaseHold(
    registrationId: string,
    phase: string,
    message: string,
    from = CCTV_HOLD,
    data: Prisma.WbLaneUpdateManyMutationInput = {},
  ) {
    const row = await prisma.wbLane.findFirst({
      where: {
        registrationId,
        phase: from,
      },
    })

    if (!row) return null

    const { count } = await prisma.wbLane.updateMany({
      where: {
        lane: row.lane,
        registrationId,
        phase: from,
      },
      data: {
        expiresAt: new Date(),
        ...data,
        phase,
        message,
      },
    })

    return count === 1 ? row : null
  },
  /**
   * Every lane still naming this registration: a hold, a session, a failed one or one sent to its exit.
   * A truck that failed on one weighbridge and moved to another has a row on both.
   */
  lanesOf(registrationId: string) {
    return prisma.wbLane.findMany({
      where: {
        registrationId,
        phase: {
          in: [...HOLD_PHASES, ...UNWEIGHED_PHASES, ...RECORDING_PHASES, 'EXIT_AUTHORIZED'],
        },
      },
    })
  },

  /** Cancelled or rejected: the truck may no longer go on. */
  async hasEnded(registrationId: string) {
    const count = await prisma.registration.count({
      where: {
        id: registrationId,
        status: {
          in: ['CANCELLED', 'REJECTED'],
        },
      },
    })

    return count > 0
  },

  /** True when the step this truck came for is already weighed, e.g. at the console after a kiosk fault. */
  async isWeighed(registrationId: string, step: string | null) {
    const weighing = await prisma.weighing.findUnique({
      where: { registrationId },
      select: { secondWeightKg: true },
    })

    return weighing !== null && (step !== 'SECOND' || weighing.secondWeightKg !== null)
  },

  /** Ends a session or hold of this registration without a weight; false when it already moved on. */
  async endSession(lane: string, registrationId: string, from: string, message: string) {
    const { count } = await prisma.wbLane.updateMany({
      where: {
        lane,
        registrationId,
        phase: from,
      },
      data: {
        phase: 'RELEASED',
        expiresAt: new Date(),
        message,
      },
    })

    return count === 1
  },
  update(lane: string, data: Prisma.WbLaneUpdateInput) {
    return prisma.wbLane.update({
      where: { lane },
      data,
    })
  },

  /** The account kiosk weighings are saved under; created inactive, with an unknown password, so it cannot log in. */
  async kioskOperatorId(username: string): Promise<string> {
    const existing = await prisma.user.findUnique({
      where: { username },
      select: { id: true },
    })

    if (existing) return existing.id

    const created = await prisma.user.upsert({
      where: { username },
      create: {
        username,
        name: 'Kiosk WB',
        role: 'OPERATOR',
        isActive: false,
        passwordHash: await hashPassword(randomBytes(24).toString('hex')),
      },
      update: {},
      select: { id: true },
    })

    return created.id
  },
}
