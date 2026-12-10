import { prisma } from '../../config/prisma'
import { TERMINAL_STATUSES } from '../../lib/flow-helpers'

export default {
  findBypassCard(cardNumber: string) {
    return prisma.rfidCard.findFirst({
      where: {
        cardNumber,
        isBypassCard: true,
      },
      select: { id: true },
    })
  },

  findActiveRegistration(cardNumber: string) {
    return prisma.registration.findFirst({
      where: {
        cardNumber,
        status: {
          notIn: [...TERMINAL_STATUSES],
        },
      },
      orderBy: { registeredAt: 'desc' },
      select: {
        id: true,
        flowCode: true,
        stageCode: true,
        cycleCount: true,
        retryCounter: true,
        stage: {
          select: { stageType: true },
        },
      },
    })
  },

  /** One IN/STATION tap per stage, cycle and retry: a repeat tap reuses the row. */
  async recordTap(data: {
    registrationId: string
    flowCode: string
    stageCode: string
    tapType: 'IN' | 'STATION'
    cycleCount: number
    retryCounter: number
    cardNumber: string
    tapSource: string
    controllerUsage: string | null
  }) {
    const { cardNumber, tapSource, controllerUsage, ...key } = data

    return prisma.$transaction(async (tx) => {
      const existing = await tx.tapRecord.findFirst({
        where: key,
        select: {
          id: true,
          controllerUsage: true,
        },
      })

      // Tapped again at another weighbridge: the row follows the truck to that bridge.
      if (existing && controllerUsage && existing.controllerUsage !== controllerUsage)
        return tx.tapRecord.update({
          where: { id: existing.id },
          data: {
            controllerUsage,
            tappedAt: new Date(),
          },
          select: { id: true },
        })

      if (existing) return { id: existing.id }

      return tx.tapRecord.create({
        data: {
          ...key,
          cardNumber,
          tapSource,
          controllerUsage,
          tappedBy: 'controller',
        },
        select: { id: true },
      })
    })
  },

  logBypassTap(data: {
    cardNumber: string
    wbUsage: string
    wbSide: string | null
    controllerIp: string
    result: string
  }) {
    return prisma.bypassCardTap.create({ data })
  },

  logControllerEvent(data: {
    controllerIp: string
    controllerPort: number
    eventType: string
    detail?: string
  }) {
    return prisma.controllerEvent.create({
      data: {
        ...data,
        detail: data.detail?.slice(0, 500),
      },
    })
  },
}
