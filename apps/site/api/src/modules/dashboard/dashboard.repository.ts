import { prisma } from '../../config/prisma'

export default {
  findActiveCommodities() {
    return prisma.commodity.findMany({
      where: { isActive: true },
      orderBy: [{ source: 'desc' }, { code: 'asc' }],
    })
  },

  findActiveFlows() {
    return prisma.flow.findMany({
      where: { isActive: true },
      include: {
        stages: {
          orderBy: { stepOrder: 'asc' },
        },
      },
    })
  },

  findRegistrationsForCommodityInRange(commodityCode: string, rangeStart: Date, rangeEnd: Date) {
    return prisma.registration.findMany({
      where: {
        registeredAt: {
          gte: rangeStart,
          lte: rangeEnd,
        },
        dos: {
          some: {
            commodityCode: commodityCode.toUpperCase(),
          },
        },
      },
      include: {
        submissions: {
          include: {
            stage: {
              select: {
                flowCode: true,
                stageCode: true,
              },
            },
          },
        },
      },
    })
  },

  countCarryOverRegistrations(
    commodityCode: string,
    stageCodes: string[],
    rangeStart: Date,
    rangeEnd: Date,
  ) {
    if (stageCodes.length === 0) {
      return Promise.resolve(0)
    }

    return prisma.registration.count({
      where: {
        registeredAt: { lt: rangeStart },
        dos: {
          some: {
            commodityCode: commodityCode.toUpperCase(),
          },
        },
        submissions: {
          some: {
            stageCode: { in: stageCodes },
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
        registeredAt: {
          gte: rangeStart,
          lte: rangeEnd,
        },
      },
      select: {
        id: true,
        status: true,
        stageCode: true,
      },
    })
  },
}
