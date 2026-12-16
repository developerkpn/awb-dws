import { randomBytes } from 'node:crypto'
import { prisma } from '../../config/prisma'
import { hashPassword } from '../../lib/password'
import { Prisma } from '../../generated/prisma/client'

/** Phases in which a session holds the lane for its card. */
export const OPEN_PHASES = ['ENTRY_ALLOWED', 'TAP1_VERIFIED', 'CAPTURED']

/** Weighed but failed CCTV: the truck stays on the bridge and the lane is held until a manager decides. */
export const CCTV_HOLD = 'CCTV_HOLD'

export default {
  lane(lane: string) {
    return prisma.wbLane.findUnique({
      where: { lane },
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
        phase: { not: CCTV_HOLD },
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

  /** Another lane this card holds now (an open session or a CCTV hold); null when none. */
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
          { phase: CCTV_HOLD },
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

  /** Ends a CCTV hold of this registration; null when no lane held it. */
  async releaseHold(registrationId: string, phase: string, message: string) {
    const row = await prisma.wbLane.findFirst({
      where: {
        registrationId,
        phase: CCTV_HOLD,
      },
    })

    if (!row) return null

    const { count } = await prisma.wbLane.updateMany({
      where: {
        lane: row.lane,
        registrationId,
        phase: CCTV_HOLD,
      },
      data: {
        phase,
        message,
        expiresAt: new Date(),
      },
    })

    return count === 1 ? row : null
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
