import { prisma } from '../../config/prisma'
import { TERMINAL_STATUSES } from '../../lib/flow-helpers'
import type { Prisma } from '../../generated/prisma/client'

export default {
  findNonTerminalRegistrations(rangeStart?: Date, rangeEnd?: Date) {
    return prisma.registration.findMany({
      where: {
        registStatus: {
          notIn: [...TERMINAL_STATUSES],
        },
        ...(rangeStart || rangeEnd
          ? {
              createdAt: {
                ...(rangeStart ? { gte: rangeStart } : {}),
                ...(rangeEnd ? { lte: rangeEnd } : {}),
              },
            }
          : {}),
      },
      include: {
        commodity: true,
        flow: {
          include: {
            stages: {
              orderBy: { stepOrder: 'asc' },
            },
          },
        },
        managerChecks: {
          include: {
            stage: {
              select: {
                id: true,
                stageCode: true,
              },
            },
          },
        },
        cctvLogs: {
          select: {
            id: true,
            severity: true,
          },
        },
      },
    })
  },

  countCompletedRegistrations(rangeStart: Date, rangeEnd: Date, byUpdatedAt: boolean) {
    const field = byUpdatedAt ? 'updatedAt' : 'createdAt'

    return prisma.registration.count({
      where: {
        registStatus: 'completed',
        [field]: {
          gte: rangeStart,
          lte: rangeEnd,
        },
      },
    })
  },

  findRegistrationsForList(params: {
    search?: string
    commodities?: string[]
    transactionType?: string
    status?: string
    dateFrom?: Date
    dateTo?: Date
    limit: number
  }) {
    const where: Prisma.RegistrationWhereInput = {}

    if (params.search) {
      where.OR = [
        {
          plateNumber: { contains: params.search },
        },
        {
          driverName: { contains: params.search },
        },
        {
          wbTicketNo: { contains: params.search },
        },
        {
          id: { contains: params.search },
        },
      ]
    }

    if (params.commodities && params.commodities.length > 0) {
      where.commodity = {
        code: {
          in: params.commodities.map((c) => c.toUpperCase()),
        },
      }
    }

    if (params.transactionType) {
      where.transactionType = params.transactionType
    }

    if (params.status === 'needs_attention' || params.status === 'cctv') {
      where.registStatus = {
        notIn: [...TERMINAL_STATUSES],
      }
    } else if (params.status === 'active') {
      where.registStatus = {
        notIn: ['on_hold', 'random_check', 'rejected', 'completed', 'cancelled'],
      }
    } else if (
      params.status &&
      ['on_hold', 'random_check', 'rejected', 'completed', 'cancelled'].includes(params.status)
    ) {
      where.registStatus = params.status
    } else if (!params.status && !params.dateFrom && !params.dateTo) {
      where.registStatus = {
        notIn: [...TERMINAL_STATUSES],
      }
    }

    if (params.status !== 'needs_attention' && params.status !== 'cctv') {
      if (params.dateFrom || params.dateTo) {
        where.createdAt = {
          ...(params.dateFrom ? { gte: params.dateFrom } : {}),
          ...(params.dateTo ? { lte: params.dateTo } : {}),
        }
      }
    }

    return prisma.registration.findMany({
      where,
      include: {
        commodity: true,
        holdStage: true,
        flow: {
          include: {
            stages: {
              orderBy: { stepOrder: 'asc' },
            },
          },
        },
        managerChecks: {
          include: {
            stage: {
              select: {
                id: true,
                stageCode: true,
              },
            },
          },
        },
        cctvLogs: {
          select: {
            id: true,
            severity: true,
          },
        },
        submissions: {
          include: {
            stage: {
              select: {
                id: true,
                stageCode: true,
              },
            },
          },
          orderBy: { submittedAt: 'desc' },
        },
        readoptRequests: {
          where: { status: 'PENDING' },
          orderBy: { requestedAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: params.limit,
    })
  },

  findRegistrationDetail(id: string) {
    return prisma.registration.findUnique({
      where: { id },
      include: {
        commodity: true,
        weighingTransaction: true,
        flow: {
          include: {
            commodity: true,
            stages: {
              orderBy: { stepOrder: 'asc' },
            },
          },
        },
        submissions: true,
        photos: {
          orderBy: { photoSequence: 'asc' },
        },
        tapRecords: {
          orderBy: { tappedAt: 'asc' },
        },
        managerChecks: {
          include: {
            stage: {
              select: {
                stageCode: true,
              },
            },
          },
        },
        cctvLogs: true,
        readoptRequests: true,
        cancelRequests: true,
      },
    })
  },

  findAllTanksAndHoles() {
    return Promise.all([
      prisma.tank.findMany({
        select: {
          id: true,
          tankNo: true,
        },
      }),
      prisma.hole.findMany({
        select: {
          id: true,
          holeNo: true,
        },
      }),
    ])
  },

  findPhotoById(photoId: string) {
    return prisma.stagePhoto.findUnique({
      where: { id: photoId },
    })
  },

  findManagerCheckWithRegistration(checkId: string) {
    return prisma.managerCheck.findUnique({
      where: { id: checkId },
      include: {
        stage: true,
        registration: {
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
            submissions: true,
            managerChecks: {
              include: {
                stage: {
                  select: {
                    stageCode: true,
                  },
                },
              },
            },
          },
        },
      },
    })
  },

  updateManagerCheck(
    checkId: string,
    data: Prisma.ManagerCheckUpdateInput,
    tx: Prisma.TransactionClient,
  ) {
    return tx.managerCheck.update({
      where: { id: checkId },
      data,
    })
  },

  freeRfidCard(cardNo: string, updatedBy: string, tx: Prisma.TransactionClient) {
    return tx.rfidCard.updateMany({
      where: { cardNo },
      data: {
        status: 'available',
        updatedBy,
      },
    })
  },

  async stampLatestCctvOverride(
    registrationId: string,
    gateType: string,
    cycleCount: number,
    decision: string,
    manager: string,
    notes: string | null,
    tx: Prisma.TransactionClient,
  ) {
    const anchor = await tx.cctvLog.findFirst({
      where: {
        registrationId,
        gateType,
        cycleCount,
      },
      orderBy: { sessionStartedAt: 'desc' },
    })

    if (!anchor) {
      return
    }

    await tx.cctvLog.updateMany({
      where: {
        registrationId,
        gateType,
        stageId: anchor.stageId,
        cycleCount: anchor.cycleCount,
        retryCounter: anchor.retryCounter,
      },
      data: {
        overrideDecision: decision,
        overrideBy: manager,
        overrideAt: new Date(),
        overrideNotes: notes,
      },
    })
  },

  createManualTap(
    data: {
      registrationId: string
      stageId: string
      cardNo: string | null
      tappedBy: string
      notes: string
      tappedAt: Date
      cycleCount: number
      retryCounter: number
    },
    tx: Prisma.TransactionClient,
  ) {
    return tx.tapRecord.create({
      data: {
        registrationId: data.registrationId,
        stageId: data.stageId,
        cardNo: data.cardNo,
        tapType: 'STATION',
        tappedBy: data.tappedBy,
        tapSource: 'manager',
        notes: data.notes,
        tappedAt: data.tappedAt,
        cycleCount: data.cycleCount,
        retryCounter: data.retryCounter,
      },
    })
  },

  findReadoptRequests(status?: string) {
    return prisma.readoptRequest.findMany({
      where: status && status !== 'ALL' ? { status } : undefined,
      include: {
        registration: {
          include: {
            flow: {
              include: {
                stages: {
                  orderBy: { stepOrder: 'asc' },
                },
              },
            },
          },
        },
      },
      orderBy: { requestedAt: 'desc' },
      take: 300,
    })
  },

  findReadoptRequestById(requestId: string) {
    return prisma.readoptRequest.findUnique({
      where: { id: requestId },
      include: {
        registration: {
          include: {
            commodity: true,
            flow: {
              include: {
                stages: {
                  orderBy: { stepOrder: 'asc' },
                },
              },
            },
          },
        },
      },
    })
  },

  findFlowWithStages(flowId: string) {
    return prisma.flow.findUnique({
      where: { id: flowId },
      include: {
        commodity: true,
        stages: {
          orderBy: { stepOrder: 'asc' },
        },
      },
    })
  },

  findFlowByCommodityCode(commodityCode: string, transactionType: string) {
    return prisma.flow.findFirst({
      where: {
        isActive: true,
        transactionType,
        commodity: {
          code: commodityCode.toUpperCase(),
        },
      },
      include: {
        commodity: true,
        stages: {
          orderBy: { stepOrder: 'asc' },
        },
      },
    })
  },

  updateReadoptRequest(
    requestId: string,
    data: Prisma.ReadoptRequestUpdateInput,
    tx: Prisma.TransactionClient = prisma as unknown as Prisma.TransactionClient,
  ) {
    return tx.readoptRequest.update({
      where: { id: requestId },
      data,
    })
  },

  findCancelRequests(status?: string) {
    return prisma.cancelRequest.findMany({
      where: status && status !== 'ALL' ? { status } : undefined,
      include: {
        registration: {
          include: {
            flow: {
              include: {
                stages: {
                  orderBy: { stepOrder: 'asc' },
                },
              },
            },
          },
        },
      },
      orderBy: { requestedAt: 'desc' },
      take: 300,
    })
  },

  findCancelRequestById(requestId: string) {
    return prisma.cancelRequest.findUnique({
      where: { id: requestId },
      include: {
        registration: {
          include: {
            flow: {
              include: {
                stages: {
                  orderBy: { stepOrder: 'asc' },
                },
              },
            },
          },
        },
      },
    })
  },

  updateCancelRequest(
    requestId: string,
    data: Prisma.CancelRequestUpdateInput,
    tx: Prisma.TransactionClient = prisma as unknown as Prisma.TransactionClient,
  ) {
    return tx.cancelRequest.update({
      where: { id: requestId },
      data,
    })
  },

  findActiveOtherRegistrationWithCard(
    cardNo: string,
    excludeRegistrationId: string,
    tx: Prisma.TransactionClient,
  ) {
    return tx.registration.findFirst({
      where: {
        cardNo,
        id: { not: excludeRegistrationId },
        registStatus: {
          notIn: [...TERMINAL_STATUSES],
        },
      },
      select: { id: true },
    })
  },

  findBypassCardUsage(rangeStart?: Date, rangeEnd?: Date) {
    return Promise.all([
      prisma.rfidCard.findMany({
        where: { isBypassCard: true },
        orderBy: { cardNo: 'asc' },
      }),
      prisma.bypassCardTap.findMany({
        where:
          rangeStart || rangeEnd
            ? {
                tappedAt: {
                  ...(rangeStart ? { gte: rangeStart } : {}),
                  ...(rangeEnd ? { lte: rangeEnd } : {}),
                },
              }
            : undefined,
        orderBy: { tappedAt: 'desc' },
      }),
    ])
  },

  upsertFcmToken(userId: string, deviceToken: string, platform = 'android') {
    return prisma.fcmToken.upsert({
      where: { deviceToken },
      create: {
        userId,
        deviceToken,
        platform,
      },
      update: {
        userId,
        platform,
      },
    })
  },

  findReportRegistrations(rangeStart: Date, rangeEnd: Date, commodityCode?: string) {
    return prisma.registration.findMany({
      where: {
        createdAt: {
          gte: rangeStart,
          lte: rangeEnd,
        },
        ...(commodityCode
          ? {
              commodity: {
                code: commodityCode.toUpperCase(),
              },
            }
          : {}),
      },
      include: {
        commodity: true,
        weighingTransaction: true,
        flow: {
          include: {
            stages: {
              orderBy: { stepOrder: 'asc' },
            },
          },
        },
        submissions: {
          include: {
            stage: {
              select: {
                id: true,
                stageCode: true,
                name: true,
                config: true,
              },
            },
          },
        },
        tapRecords: {
          include: {
            stage: {
              select: {
                id: true,
                stageCode: true,
                name: true,
                requiresTapIn: true,
              },
            },
          },
        },
        cctvLogs: {
          select: {
            id: true,
            severity: true,
            overrideDecision: true,
            isValid: true,
          },
        },
        managerChecks: {
          include: {
            stage: {
              select: {
                stageCode: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: 5000,
    })
  },
}
