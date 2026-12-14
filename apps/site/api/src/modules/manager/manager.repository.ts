import { MobileApiError } from '../../lib/mobile-response'
import { prisma } from '../../config/prisma'
import { TERMINAL_STATUSES } from '../../lib/flow-helpers'
import type { Prisma } from '../../generated/prisma/client'

export default {
  findNonTerminalRegistrations(rangeStart?: Date, rangeEnd?: Date) {
    return prisma.registration.findMany({
      where: {
        status: {
          notIn: [...TERMINAL_STATUSES],
        },
        ...(rangeStart || rangeEnd
          ? {
              registeredAt: {
                ...(rangeStart ? { gte: rangeStart } : {}),
                ...(rangeEnd ? { lte: rangeEnd } : {}),
              },
            }
          : {}),
      },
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
        managerChecks: {
          include: {
            stage: {
              select: {
                flowCode: true,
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
    const field = byUpdatedAt ? 'updatedAt' : 'registeredAt'

    return prisma.registration.count({
      where: {
        status: 'COMPLETED',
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
    const andClauses: Prisma.RegistrationWhereInput[] = []

    if (params.search) {
      andClauses.push({
        OR: [
          {
            plateNumber: { contains: params.search },
          },
          {
            driverName: { contains: params.search },
          },
          {
            number: { contains: params.search },
          },
          {
            id: { contains: params.search },
          },
        ],
      })
    }

    if (params.commodities && params.commodities.length > 0) {
      andClauses.push({
        dos: {
          some: {
            commodityCode: {
              in: params.commodities.map((c) => c.toUpperCase()),
            },
          },
        },
      })
    }

    if (params.transactionType) {
      andClauses.push({
        dos: {
          some: {
            transactionCode: params.transactionType,
          },
        },
      })
    }

    if (params.status === 'needs_attention' || params.status === 'cctv') {
      andClauses.push({
        status: {
          notIn: [...TERMINAL_STATUSES],
        },
      })
    } else if (params.status === 'active') {
      andClauses.push({
        status: 'ACTIVE',
      })
    } else if (
      params.status &&
      ['on_hold', 'random_check', 'rejected', 'completed', 'cancelled'].includes(params.status)
    ) {
      andClauses.push({
        status: params.status.toUpperCase(),
      })
    } else if (!params.status && !params.dateFrom && !params.dateTo) {
      andClauses.push({
        status: {
          notIn: [...TERMINAL_STATUSES],
        },
      })
    }

    if (params.status !== 'needs_attention' && params.status !== 'cctv') {
      if (params.dateFrom || params.dateTo) {
        andClauses.push({
          registeredAt: {
            ...(params.dateFrom ? { gte: params.dateFrom } : {}),
            ...(params.dateTo ? { lte: params.dateTo } : {}),
          },
        })
      }
    }

    return prisma.registration.findMany({
      where: andClauses.length ? { AND: andClauses } : {},
      include: {
        dos: {
          orderBy: { lineNumber: 'asc' },
        },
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
                flowCode: true,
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
                flowCode: true,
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
      orderBy: { registeredAt: 'desc' },
      take: params.limit,
    })
  },

  findRegistrationDetail(id: string) {
    return prisma.registration.findUnique({
      where: { id },
      include: {
        dos: {
          include: {
            qualities: true,
          },
          orderBy: { lineNumber: 'asc' },
        },
        weighing: true,
        flow: {
          include: {
            stages: {
              orderBy: { stepOrder: 'asc' },
            },
          },
        },
        submissions: true,
        stagePhotos: {
          orderBy: { photoSequence: 'asc' },
        },
        tapRecords: {
          orderBy: { tappedAt: 'asc' },
        },
        managerChecks: {
          include: {
            stage: {
              select: {
                flowCode: true,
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
            submissions: true,
            managerChecks: {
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
        },
      },
    })
  },

  /** Decides a check only while it is still PENDING; false means another approval won. */
  async decidePendingManagerCheck(
    checkId: string,
    data: Prisma.ManagerCheckUncheckedUpdateManyInput,
    tx: Prisma.TransactionClient,
  ) {
    const { count } = await tx.managerCheck.updateMany({
      where: {
        id: checkId,
        checkStatus: 'PENDING',
      },
      data,
    })

    return count === 1
  },

  freeRfidCard(cardNumber: string, updatedBy: string, tx: Prisma.TransactionClient) {
    return tx.rfidCard.updateMany({
      where: { cardNumber },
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
        flowCode: anchor.flowCode,
        stageCode: anchor.stageCode,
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
      flowCode: string
      stageCode: string
      cardNumber: string | null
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
        flowCode: data.flowCode,
        stageCode: data.stageCode,
        cardNumber: data.cardNumber,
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
        },
      },
    })
  },

  findFlowWithStages(flowCode: string) {
    return prisma.flow.findUnique({
      where: { code: flowCode },
      include: {
        stages: {
          orderBy: { stepOrder: 'asc' },
        },
      },
    })
  },

  async findFlowByCommodityCode(commodityCode: string, transactionCode: string) {
    const upperCommodity = commodityCode.toUpperCase()
    const upperTx = transactionCode.toUpperCase()

    const rules = await prisma.flowRule.findMany({
      where: {
        OR: [
          {
            commodityCode: upperCommodity,
            transactionCode: upperTx,
          },
          {
            commodityCode: upperCommodity,
            transactionCode: null,
          },
          {
            commodityCode: null,
            transactionCode: upperTx,
          },
        ],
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
    })

    const matched =
      rules.find((r) => r.commodityCode === upperCommodity && r.transactionCode === upperTx) ??
      rules.find((r) => r.commodityCode === upperCommodity && r.transactionCode === null) ??
      rules.find((r) => r.commodityCode === null && r.transactionCode === upperTx)

    return matched?.flow?.isActive ? matched.flow : null
  },

  /** Decides the request only while it is still PENDING, so two managers cannot both apply it. */
  async updateReadoptRequest(
    requestId: string,
    data: Prisma.ReadoptRequestUncheckedUpdateManyInput,
    tx: Prisma.TransactionClient = prisma as unknown as Prisma.TransactionClient,
  ) {
    const { count } = await tx.readoptRequest.updateMany({
      where: {
        id: requestId,
        status: 'PENDING',
      },
      data,
    })

    if (count === 0) throw new MobileApiError('Pengajuan ini sudah diputuskan.', 422)
  },

  findCancelRequests(status?: string) {
    return prisma.cancelRequest.findMany({
      where: status && status !== 'ALL' ? { status } : undefined,
      include: {
        registration: {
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
        },
      },
    })
  },

  /** Decides the request only while it is still PENDING, so two managers cannot both apply it. */
  async updateCancelRequest(
    requestId: string,
    data: Prisma.CancelRequestUncheckedUpdateManyInput,
    tx: Prisma.TransactionClient = prisma as unknown as Prisma.TransactionClient,
  ) {
    const { count } = await tx.cancelRequest.updateMany({
      where: {
        id: requestId,
        status: 'PENDING',
      },
      data,
    })

    if (count === 0) throw new MobileApiError('Pengajuan ini sudah diputuskan.', 422)
  },

  findActiveOtherRegistrationWithCard(
    cardNumber: string,
    excludeRegistrationId: string,
    tx: Prisma.TransactionClient,
  ) {
    return tx.registration.findFirst({
      where: {
        cardNumber,
        id: { not: excludeRegistrationId },
        status: {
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
        orderBy: { cardNumber: 'asc' },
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
        registeredAt: {
          gte: rangeStart,
          lte: rangeEnd,
        },
        ...(commodityCode
          ? {
              dos: {
                some: {
                  commodityCode: commodityCode.toUpperCase(),
                },
              },
            }
          : {}),
      },
      include: {
        dos: {
          orderBy: { lineNumber: 'asc' },
        },
        weighing: true,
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
                flowCode: true,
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
                flowCode: true,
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
      orderBy: { registeredAt: 'asc' },
      take: 5000,
    })
  },
}
