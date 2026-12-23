import type { FlowStageCode, WeighingStep } from '@awb/contracts'
import { prisma } from '../../config/prisma'
import holdRepository from './hold.repository'
import { Prisma } from '../../generated/prisma/client'
import type {
  FirstWeightSave,
  SecondWeightSave,
  WeighingCancelSave,
  WeighingCorrectionSave,
  WeighingQueueFilter,
} from '../../types/weighing'

const blank = (value: string) => value || null

/** Exact decimal arithmetic for weights, so services need not import the database client. */
export const Decimal = Prisma.Decimal

const operatorName = {
  select: { name: true },
} as const

const STAGE_OF_STEP = {
  FIRST: 'wb_in',
  SECOND: 'wb_out',
} as const satisfies Record<WeighingStep, FlowStageCode>

const QUEUE_STAGES = Object.values(STAGE_OF_STEP)

export const WEIGHING_QUEUE_INCLUDE = {
  dos: {
    select: {
      doNumber: true,
      poNumber: true,
      poItem: true,
      transactionCode: true,
      commodityCode: true,
      commodityName: true,
      relationName: true,
    },
    orderBy: { lineNumber: 'asc' },
  },
  weighing: {
    select: {
      number: true,
      firstWeightKg: true,
      firstWeighedAt: true,
      firstWeighbridge: true,
    },
  },
} as const

export const WEIGHING_FORM_INCLUDE = {
  dos: {
    include: {
      qualities: {
        orderBy: { lineNumber: 'asc' },
      },
    },
    orderBy: { lineNumber: 'asc' },
  },
  weighing: {
    include: {
      firstWeighedBy: operatorName,
      secondWeighedBy: operatorName,
    },
  },
  photos: {
    select: { kind: true },
  },
} as const

export const TICKET_INCLUDE = {
  dos: {
    include: {
      qualities: {
        orderBy: { lineNumber: 'asc' },
      },
    },
    orderBy: { lineNumber: 'asc' },
  },
  weighing: {
    include: {
      firstWeighedBy: operatorName,
      secondWeighedBy: operatorName,
      corrections: {
        include: { correctedBy: operatorName },
        orderBy: { correctedAt: 'desc' },
      },
    },
  },
} as const

/** The truck is still at the stage the operator saw, so two consoles cannot weigh it twice. */
export class StageMovedError extends Error {}

/** A copy after the first was printed without saying why. */
export class ReprintReasonError extends Error {}

/** Start of a local calendar day; date is YYYY-MM-DD. */
const localDay = (date: string, addDays = 0) => {
  const day = new Date(`${date}T00:00:00`)

  day.setDate(day.getDate() + addDays)

  return day
}

function headerData(data: FirstWeightSave['header']) {
  return {
    deliveryNote: blank(data.deliveryNote),
    isDifferentEstate: data.isDifferentEstate,
    ticketRemark: blank(data.ticketRemark),
    reportRemark: blank(data.reportRemark),
    sealNumber: blank(data.sealNumber),
    additionalInfo: blank(data.additionalInfo),
  }
}

async function moveStage(
  tx: Prisma.TransactionClient,
  registrationId: string,
  from: FlowStageCode,
  to: string,
  header: FirstWeightSave['header'],
) {
  const moved = await tx.registration.updateMany({
    where: {
      id: registrationId,
      status: 'ACTIVE',
      stageCode: from,
    },
    data: {
      stageCode: to,
      ...headerData(header),
    },
  })

  if (moved.count !== 1) throw new StageMovedError()
}

export default {
  async queue(filter: WeighingQueueFilter) {
    const search = filter.search?.trim()

    const where: Prisma.RegistrationWhereInput = {
      status: 'ACTIVE',
      stageCode: {
        in: [...QUEUE_STAGES],
      },
      ...(filter.from || filter.to
        ? {
            registeredAt: {
              ...(filter.from
                ? {
                    gte: localDay(filter.from),
                  }
                : {}),
              ...(filter.to
                ? {
                    lt: localDay(filter.to, 1),
                  }
                : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              {
                number: { contains: search },
              },
              {
                plateNumber: { contains: search },
              },
              {
                cardNumber: { contains: search },
              },
              {
                driverName: { contains: search },
              },
              {
                queueTicketNumber: { contains: search },
              },
              {
                dos: {
                  some: {
                    OR: [
                      {
                        doNumber: { contains: search },
                      },
                      {
                        poNumber: { contains: search },
                      },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    }

    const listWhere: Prisma.RegistrationWhereInput = filter.step
      ? {
          ...where,
          stageCode: STAGE_OF_STEP[filter.step],
        }
      : where

    const direction = filter.sortDirection

    const [items, total, groups] = await Promise.all([
      prisma.registration.findMany({
        where: listWhere,
        include: WEIGHING_QUEUE_INCLUDE,
        orderBy: [
          filter.sortBy === 'firstWeighedAt'
            ? {
                weighing: { firstWeighedAt: direction },
              }
            : {
                [filter.sortBy]: direction,
              },
          ...(filter.sortBy === 'registeredAt'
            ? []
            : [
                {
                  registeredAt: direction,
                },
              ]),
          { id: direction },
        ],
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      prisma.registration.count({ where: listWhere }),
      prisma.registration.groupBy({
        by: ['stageCode'],
        where,
        _count: { _all: true },
      }),
    ])

    return {
      items,
      total,
      groups,
    }
  },
  ticketSource(registrationId: string) {
    return prisma.registration.findUnique({
      where: { id: registrationId },
      include: TICKET_INCLUDE,
    })
  },
  relation(code: string) {
    return prisma.relation.findFirst({
      where: {
        code,
        source: 'SAP',
      },
      select: {
        name: true,
        city: true,
      },
      orderBy: { updatedAt: 'desc' },
    })
  },
  operatorName(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: { name: true },
    })
  },
  /** Counts the copy on the weighing row first, so two prints at once never share a copy number. */
  recordTicketPrint(weighingId: string, operatorId: string, reason: string | undefined) {
    return prisma.$transaction(async (tx) => {
      const { ticketPrintCount } = await tx.weighing.update({
        where: { id: weighingId },
        data: {
          ticketPrintCount: { increment: 1 },
        },
        select: { ticketPrintCount: true },
      })

      if (ticketPrintCount > 1 && !reason) throw new ReprintReasonError()

      await tx.weighingTicketPrint.create({
        data: {
          weighingId,
          copyNumber: ticketPrintCount,
          printedById: operatorId,
          reason: reason ?? null,
        },
      })

      return ticketPrintCount
    })
  },
  tareHistory(plateNumber: string, exceptRegistrationId: string, take: number) {
    return prisma.weighing.findMany({
      where: {
        status: 'COMPLETED',
        registrationId: { not: exceptRegistrationId },
        registration: {
          plateNumber,
          status: { not: 'CANCELLED' },
        },
      },
      select: {
        number: true,
        secondWeighedAt: true,
        tareKg: true,
      },
      orderBy: { secondWeighedAt: 'desc' },
      take,
    })
  },
  /** The truck leaves before its second weight: the registration, any open weighing and the card are released together. */
  cancel(save: WeighingCancelSave) {
    return prisma.$transaction(async (tx) => {
      const cancelled = await tx.registration.updateMany({
        where: {
          id: save.registrationId,
          status: {
            in: ['ACTIVE', 'ON_HOLD'],
          },
          OR: [
            {
              weighing: { is: null },
            },
            {
              weighing: {
                is: { status: 'OPEN' },
              },
            },
          ],
        },
        data: {
          status: 'CANCELLED',
          cancelledAt: save.cancelledAt,
          cancelledById: save.operatorId,
          cancelReason: save.reason,
        },
      })

      if (cancelled.count !== 1) throw new StageMovedError()

      const { cardNumber } = await tx.registration.findUniqueOrThrow({
        where: { id: save.registrationId },
        select: { cardNumber: true },
      })

      if (cardNumber)
        await tx.rfidCard.updateMany({
          where: { cardNumber },
          data: {
            status: 'available',
            updatedBy: save.operatorId,
          },
        })

      // A truck waiting on a manager leaves no decision behind: its hold and checks close with it.
      const { name } = await tx.user.findUniqueOrThrow({
        where: { id: save.operatorId },
        select: { name: true },
      })

      await holdRepository.closeDecisions(tx, save.registrationId, {
        via: 'CONSOLE',
        by: name,
        reason: save.reason,
        at: save.cancelledAt,
      })

      const weighing = await tx.weighing.findUnique({
        where: { registrationId: save.registrationId },
        select: { number: true },
      })

      if (weighing)
        await tx.weighing.update({
          where: { registrationId: save.registrationId },
          data: { status: 'CANCELLED' },
        })

      return weighing
    })
  },
  correct(save: WeighingCorrectionSave) {
    return prisma.$transaction(async (tx) => {
      await tx.registration.update({
        where: { id: save.registrationId },
        data: {
          deliveryNote: blank(save.header.deliveryNote),
          ticketRemark: blank(save.header.ticketRemark),
          reportRemark: blank(save.header.reportRemark),
          sealNumber: blank(save.header.sealNumber),
          additionalInfo: blank(save.header.additionalInfo),
        },
      })

      await tx.weighing.update({
        where: { id: save.weighingId },
        data: { reportDate: save.reportDate },
      })

      await tx.weighingCorrection.create({
        data: {
          weighingId: save.weighingId,
          reason: save.reason,
          changes: JSON.stringify(save.changes),
          correctedById: save.operatorId,
        },
      })
    })
  },
  /** Weighbridges (controller usage) whose WB controllers are set up for this operator PC. */
  async weighbridgesOfPc(pcIp: string) {
    const rows = await prisma.controller.findMany({
      where: {
        pcIp,
        isWbController: true,
        isActive: true,
      },
      select: { usage: true },
      distinct: ['usage'],
    })

    return rows.flatMap((row) => (row.usage ? [row.usage] : []))
  },
  camerasOf(weighbridge: string) {
    return prisma.controller.findMany({
      where: {
        usage: weighbridge,
        isWbController: true,
        isActive: true,
        wbSide: { not: null },
      },
      select: {
        wbSide: true,
        cctvStreamUrl: true,
        cctvStreamPort: true,
      },
      orderBy: { wbSide: 'asc' },
    })
  },
  form(registrationId: string) {
    return prisma.registration.findUnique({
      where: { id: registrationId },
      include: WEIGHING_FORM_INCLUDE,
    })
  },
  /** The DO quantity in kg; a DO pulled from SAP and backfilled from WB.NET carries the same number. */
  async doQuantities(doNumbers: string[]) {
    const rows = await prisma.contract.findMany({
      where: {
        doNumber: { in: doNumbers },
        isActive: true,
      },
      select: {
        doNumber: true,
        quantityKg: true,
      },
      orderBy: { updatedAt: 'desc' },
    })

    const quantities = new Map<string, Prisma.Decimal>()

    for (const row of rows) {
      if (row.quantityKg && !quantities.has(row.doNumber))
        quantities.set(row.doNumber, row.quantityKg)
    }

    return quantities
  },
  /** Net already weighed out on each DO by other trucks that were not cancelled. */
  async weighedNet(doNumbers: string[], exceptRegistrationId: string) {
    const rows = await prisma.registrationDo.findMany({
      where: {
        doNumber: { in: doNumbers },
        registrationId: { not: exceptRegistrationId },
        registration: {
          status: { not: 'CANCELLED' },
          weighing: { status: 'COMPLETED' },
        },
      },
      select: {
        doNumber: true,
        netKg: true,
        registration: {
          select: {
            weighing: {
              select: { netKg: true },
            },
            _count: {
              select: { dos: true },
            },
          },
        },
      },
    })

    const totals = new Map<string, Prisma.Decimal>()

    for (const row of rows) {
      // A truck weighed before DO shares were kept counted its whole net on its only DO.
      const net =
        row.netKg ??
        (row.registration._count.dos === 1 ? row.registration.weighing?.netKg : undefined)

      if (net)
        totals.set(row.doNumber, (totals.get(row.doNumber) ?? new Prisma.Decimal(0)).plus(net))
    }

    return totals
  },
  async nextStage(flowCode: string, stageCode: string) {
    const stages = await prisma.flowStage.findMany({
      where: { flowCode },
      orderBy: { stepOrder: 'asc' },
      select: { stageCode: true },
    })

    const index = stages.findIndex((stage) => stage.stageCode === stageCode)

    return index >= 0 ? (stages[index + 1]?.stageCode ?? null) : null
  },
  saveFirst(save: FirstWeightSave) {
    return prisma.$transaction(async (tx) => {
      await moveStage(tx, save.registrationId, 'wb_in', save.nextStage, save.header)

      const counter = await tx.counter.upsert({
        where: { key: 'weighing' },
        create: {
          key: 'weighing',
          value: 1,
        },
        update: {
          value: { increment: 1 },
        },
      })

      return tx.weighing.create({
        data: {
          registrationId: save.registrationId,
          number: save.numberPrefix + String(counter.value).padStart(6, '0'),
          reportDate: save.reportDate,
          status: 'OPEN',
          firstWeightKg: save.weightKg,
          firstWeighedAt: save.weighedAt,
          firstWeighedById: save.operatorId,
          firstIsManual: save.isManual,
          firstManualReason: save.manualReason,
          firstWeighbridge: save.weighbridge,
          referenceTareMinKg: save.referenceTare.minKg,
          referenceTareMaxKg: save.referenceTare.maxKg,
          referenceTareCount: save.referenceTare.count,
          isOverTare: save.isOverTare,
        },
        select: { number: true },
      })
    })
  },
  saveSecond(save: SecondWeightSave) {
    return prisma.$transaction(async (tx) => {
      await moveStage(tx, save.registrationId, 'wb_out', save.nextStage, save.header)

      for (const quality of save.qualities) {
        await tx.registrationQuality.update({
          where: { id: quality.id },
          data: {
            factoryValue: blank(quality.factoryValue),
          },
        })
      }

      for (const line of save.doShares) {
        await tx.registrationDo.update({
          where: { id: line.id },
          data: {
            receivedKg: line.receivedKg,
            deductedKg: line.deductedKg,
            netKg: line.netKg,
          },
        })
      }

      return tx.weighing.update({
        where: {
          registrationId: save.registrationId,
          status: 'OPEN',
        },
        data: {
          reportDate: save.reportDate,
          status: 'COMPLETED',
          secondWeightKg: save.weightKg,
          secondWeighedAt: save.weighedAt,
          secondWeighedById: save.operatorId,
          secondIsManual: save.isManual,
          secondManualReason: save.manualReason,
          secondWeighbridge: save.weighbridge,
          grossKg: save.grossKg,
          tareKg: save.tareKg,
          deductionKg: save.deductionKg,
          netKg: save.netKg,
        },
        select: { number: true },
      })
    })
  },
}
