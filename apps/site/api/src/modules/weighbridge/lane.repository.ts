import { randomBytes } from 'node:crypto'
import { prisma } from '../../config/prisma'
import { hashPassword } from '../../lib/password'
import { Prisma } from '../../generated/prisma/client'

/** Phases in which a session holds the lane for its card. */
export const OPEN_PHASES = ['ENTRY_ALLOWED', 'TAP1_VERIFIED', 'CAPTURED']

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
        tap1At: now,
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
