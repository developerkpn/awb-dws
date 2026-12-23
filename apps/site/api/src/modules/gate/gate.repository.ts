import { prisma } from '../../config/prisma'
import { TERMINAL_STATUSES } from '../../lib/flow-helpers'
import type { TruckOnWeighbridge } from '../../types/controller'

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
          releasedAt: true,
        },
      })

      // Tapped again at another weighbridge, or after a release: the row follows the truck there.
      if (
        existing &&
        controllerUsage &&
        (existing.controllerUsage !== controllerUsage || existing.releasedAt)
      )
        return tx.tapRecord.update({
          where: { id: existing.id },
          data: {
            controllerUsage,
            tappedAt: new Date(),
            releasedAt: null,
            releasedBy: null,
            releaseReason: null,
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

  /**
   * The truck on each weighbridge: not finished, at a weighbridge stage, and its latest tap is an
   * IN at that weighbridge for the current stage, cycle and retry that nobody released.
   */
  async findTrucksOnWeighbridges(): Promise<TruckOnWeighbridge[]> {
    const rows = await prisma.registration.findMany({
      where: {
        status: {
          notIn: [...TERMINAL_STATUSES],
        },
        OR: [
          {
            stageCode: {
              in: ['wb_in', 'wb_out'],
            },
          },
          {
            stage: { stageType: 'weighbridge' },
          },
        ],
      },
      select: {
        id: true,
        number: true,
        plateNumber: true,
        stageCode: true,
        cycleCount: true,
        retryCounter: true,
        tapRecords: {
          orderBy: { tappedAt: 'desc' },
          take: 1,
          select: {
            id: true,
            stageCode: true,
            tapType: true,
            cycleCount: true,
            retryCounter: true,
            controllerUsage: true,
            releasedAt: true,
            tappedAt: true,
          },
        },
      },
    })

    return rows.flatMap((row) => {
      const tap = row.tapRecords[0]

      const holds =
        tap?.controllerUsage &&
        tap.tapType === 'IN' &&
        !tap.releasedAt &&
        tap.stageCode === row.stageCode &&
        tap.cycleCount === row.cycleCount &&
        tap.retryCounter === row.retryCounter

      return holds
        ? [
            {
              usage: tap.controllerUsage as string,
              tapId: tap.id,
              tappedAt: tap.tappedAt,
              registrationId: row.id,
              registrationNumber: row.number,
              plateNumber: row.plateNumber,
              stageCode: row.stageCode,
              lanePhase: null,
            },
          ]
        : []
    })
  },

  /** Frees a weighbridge by hand, only if that tap still holds it. */
  releaseTap(tapId: string, releasedBy: string, reason: string) {
    return prisma.tapRecord.updateMany({
      where: {
        id: tapId,
        releasedAt: null,
      },
      data: {
        releasedAt: new Date(),
        releasedBy: releasedBy.slice(0, 100),
        releaseReason: reason,
      },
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
