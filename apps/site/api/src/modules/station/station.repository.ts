import { prisma } from '../../config/prisma'
import { PRESENCE_TAP_TYPES } from '../../lib/flow-helpers'

export default {
  findActiveStagesForStation(stageCodes: string[]) {
    return prisma.flowStage.findMany({
      where: {
        stageCode: { in: stageCodes },
        flow: {
          isActive: true,
        },
      },
      include: {
        flow: {
          include: {
            stages: {
              orderBy: { stepOrder: 'asc' },
            },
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
        dos: {
          orderBy: { lineNumber: 'asc' },
        },
        flow: {
          include: {
            stages: {
              orderBy: { stepOrder: 'asc' },
            },
          },
        },
      },
    })
  },

  findActiveRegistrationsAtPivots(
    flowPivots: Array<{ flowCode: string; stageCodes: string[] }>,
    commodityCode: string,
    statusFilter: string[],
  ) {
    if (flowPivots.length === 0) {
      return Promise.resolve([])
    }

    return prisma.registration.findMany({
      where: {
        status: { in: statusFilter },
        dos: {
          some: {
            commodityCode: commodityCode.toUpperCase(),
          },
        },
        OR: flowPivots.map((fp) => ({
          flowCode: fp.flowCode,
          stageCode: { in: fp.stageCodes },
        })),
      },
      include: {
        dos: {
          orderBy: { lineNumber: 'asc' },
        },
        submissions: {
          include: {
            stage: {
              select: {
                flowCode: true,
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

  findCompletedRegistrationsForStages(
    stageCodes: string[],
    commodityCode: string,
    rangeStart: Date,
    rangeEnd: Date,
  ) {
    if (stageCodes.length === 0) {
      return Promise.resolve([])
    }

    return prisma.registration.findMany({
      where: {
        dos: {
          some: {
            commodityCode: commodityCode.toUpperCase(),
          },
        },
        OR: [
          {
            submissions: {
              some: {
                stageCode: { in: stageCodes },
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
                stageCode: { in: stageCodes },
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
        dos: {
          orderBy: { lineNumber: 'asc' },
        },
        submissions: {
          include: {
            stage: {
              select: {
                flowCode: true,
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
        dos: {
          select: {
            commodityCode: true,
            commodityName: true,
          },
          orderBy: { lineNumber: 'asc' },
        },
        weighing: {
          select: {
            firstWeightKg: true,
            secondWeightKg: true,
            netKg: true,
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
        number: ticketNo,
        dos: {
          some: {
            commodityCode: commodityCode.toUpperCase(),
          },
        },
      },
      include: {
        dos: {
          include: {
            qualities: true,
          },
          orderBy: { lineNumber: 'asc' },
        },
        flow: {
          include: {
            stages: true,
          },
        },
        weighing: true,
      },
      orderBy: { createdAt: 'desc' },
    })
  },
}
