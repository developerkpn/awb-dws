import { prisma } from '../../config/prisma'

export default {
  findActiveCommodities() {
    return prisma.commodity.findMany({
      where: { isActive: true },
      orderBy: { code: 'asc' },
    })
  },

  findActiveFlowsForCommodity(commodityId: string) {
    return prisma.flow.findMany({
      where: {
        isActive: true,
        commodityId,
      },
      include: {
        stages: {
          orderBy: { stepOrder: 'asc' },
        },
      },
    })
  },

  findRegistrationsForFlowsInRange(flowIds: string[], rangeStart: Date, rangeEnd: Date) {
    if (flowIds.length === 0) {
      return Promise.resolve([])
    }

    return prisma.registration.findMany({
      where: {
        flowId: { in: flowIds },
        createdAt: {
          gte: rangeStart,
          lte: rangeEnd,
        },
      },
      include: {
        submissions: {
          include: {
            stage: {
              select: {
                id: true,
                stageCode: true,
              },
            },
          },
        },
      },
    })
  },

  countCarryOverRegistrations(
    flowIds: string[],
    stageIds: string[],
    rangeStart: Date,
    rangeEnd: Date,
  ) {
    if (flowIds.length === 0 || stageIds.length === 0) {
      return Promise.resolve(0)
    }

    return prisma.registration.count({
      where: {
        flowId: { in: flowIds },
        createdAt: { lt: rangeStart },
        submissions: {
          some: {
            stageId: { in: stageIds },
            status: 'approved',
            createdAt: {
              gte: rangeStart,
              lte: rangeEnd,
            },
          },
        },
      },
    })
  },

  findRegistrationsCreatedInRange(rangeStart: Date, rangeEnd: Date) {
    return prisma.registration.findMany({
      where: {
        createdAt: {
          gte: rangeStart,
          lte: rangeEnd,
        },
      },
      select: {
        id: true,
        registStatus: true,
      },
    })
  },
}
