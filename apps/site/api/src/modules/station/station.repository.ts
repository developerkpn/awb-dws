import { prisma } from '../../config/prisma'
import { PRESENCE_TAP_TYPES } from '../../lib/flow-helpers'

export default {
  findActiveStagesForStationCommodity(stageCodes: string[], commodityCode: string) {
    return prisma.flowStage.findMany({
      where: {
        stageCode: { in: stageCodes },
        flow: {
          isActive: true,
          commodity: {
            code: commodityCode.toUpperCase(),
          },
        },
      },
      include: {
        flow: {
          include: {
            stages: {
              orderBy: { stepOrder: 'asc' },
            },
            commodity: true,
          },
        },
      },
      orderBy: { stepOrder: 'asc' },
    })
  },

  findRegistrationWithFlow(registrationId: string) {
    return prisma.registration.findUnique({
      where: { id: registrationId },
      include: {
        commodity: true,
        flow: {
          include: {
            commodity: true,
            stages: {
              orderBy: { stepOrder: 'asc' },
            },
          },
        },
      },
    })
  },

  findActiveRegistrationsAtPivots(
    flowPivots: Array<{ flowId: string; pivot: number }>,
    statusFilter: string[],
  ) {
    if (flowPivots.length === 0) {
      return Promise.resolve([])
    }

    return prisma.registration.findMany({
      where: {
        registStatus: { in: statusFilter },
        OR: flowPivots.map((fp) => ({
          flowId: fp.flowId,
          currentStageIndex: fp.pivot,
        })),
      },
      include: {
        commodity: true,
        submissions: {
          include: {
            stage: {
              select: {
                id: true,
                name: true,
                stageCode: true,
              },
            },
          },
          orderBy: { submittedAt: 'desc' },
        },
        tapRecords: {
          where: {
            tapType: {
              in: [...PRESENCE_TAP_TYPES],
            },
          },
        },
        labHoldDecisions: {
          orderBy: { decidedAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'asc' },
    })
  },

  findCompletedRegistrationsForStages(stageIds: string[], rangeStart: Date, rangeEnd: Date) {
    if (stageIds.length === 0) {
      return Promise.resolve([])
    }

    return prisma.registration.findMany({
      where: {
        OR: [
          {
            submissions: {
              some: {
                stageId: { in: stageIds },
                status: 'approved',
                submittedAt: {
                  gte: rangeStart,
                  lte: rangeEnd,
                },
              },
            },
          },
          {
            labHoldDecisions: {
              some: {
                stageId: { in: stageIds },
                decidedAt: {
                  gte: rangeStart,
                  lte: rangeEnd,
                },
              },
            },
          },
        ],
      },
      include: {
        commodity: true,
        submissions: {
          include: {
            stage: {
              select: {
                id: true,
                name: true,
                stageCode: true,
              },
            },
          },
          orderBy: { submittedAt: 'desc' },
        },
        tapRecords: {
          where: {
            tapType: {
              in: [...PRESENCE_TAP_TYPES],
            },
          },
        },
        labHoldDecisions: {
          orderBy: { decidedAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    })
  },

  findActiveTanks() {
    return prisma.tank.findMany({
      where: { isActive: true },
      orderBy: { tankNo: 'asc' },
    })
  },

  findAllTanks() {
    return prisma.tank.findMany({
      select: {
        id: true,
        tankNo: true,
      },
    })
  },

  findActiveHoles() {
    return prisma.hole.findMany({
      where: { isActive: true },
      orderBy: { holeNo: 'asc' },
    })
  },

  findRegistrationsForTankTonnage(commodityCode: string, rangeStart: Date, rangeEnd: Date) {
    return prisma.registration.findMany({
      where: {
        createdAt: {
          gte: rangeStart,
          lte: rangeEnd,
        },
        commodity: {
          code: commodityCode.toUpperCase(),
        },
      },
      include: {
        weighingTransaction: {
          select: {
            weightIn: true,
            weightOut: true,
            netWeight: true,
          },
        },
        submissions: {
          include: {
            stage: {
              select: {
                stageCode: true,
                config: true,
              },
            },
          },
        },
      },
    })
  },

  findTicketForSupplierInfo(ticketNo: string, commodityCode: string) {
    return prisma.registration.findFirst({
      where: {
        wbTicketNo: ticketNo,
        commodity: {
          code: commodityCode.toUpperCase(),
        },
      },
      include: {
        flow: {
          include: {
            stages: true,
          },
        },
        weighingTransaction: true,
      },
      orderBy: { createdAt: 'desc' },
    })
  },
}
