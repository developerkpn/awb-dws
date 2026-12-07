import type { FlowStageCode } from '@awb/contracts'
import { prisma } from '../../config/prisma'
import { Prisma } from '../../generated/prisma/client'
import type { FirstWeightSave, SecondWeightSave, WeighingQueueFilter } from '../../types/weighing'

const blank = (value: string) => value || null

/** Exact decimal arithmetic for weights, so services need not import the database client. */
export const Decimal = Prisma.Decimal

const operatorName = {
  select: { name: true },
} as const

export const WEIGHING_QUEUE_INCLUDE = {
  dos: {
    select: {
      doNumber: true,
      transactionCode: true,
      commodityName: true,
    },
    orderBy: { lineNumber: 'asc' },
  },
  weighing: {
    select: {
      number: true,
      firstWeightKg: true,
      firstWeighedAt: true,
    },
  },
} as const

export const WEIGHING_FORM_INCLUDE = {
  dos: {
    include: {
      deductions: {
        orderBy: { lineNumber: 'asc' },
      },
      qualities: {
        orderBy: { lineNumber: 'asc' },
      },
    },
    orderBy: { lineNumber: 'asc' },
  },
  destinations: {
    select: {
      code: true,
      name: true,
    },
    orderBy: { lineNumber: 'asc' },
  },
  weighing: {
    include: {
      firstWeighedBy: operatorName,
      secondWeighedBy: operatorName,
    },
  },
} as const

/** The truck is still at the stage the operator saw, so two consoles cannot weigh it twice. */
export class StageMovedError extends Error {}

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
  queue(filter: WeighingQueueFilter) {
    const stages: FlowStageCode[] =
      filter.step === 'FIRST'
        ? ['wb_in']
        : filter.step === 'SECOND'
          ? ['wb_out']
          : ['wb_in', 'wb_out']

    const search = filter.search?.trim()

    return prisma.registration.findMany({
      where: {
        status: 'ACTIVE',
        stageCode: { in: stages },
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
              ],
            }
          : {}),
      },
      include: WEIGHING_QUEUE_INCLUDE,
      orderBy: [{ registeredAt: 'asc' }, { id: 'asc' }],
      take: 200,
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
        registration: {
          select: {
            weighing: {
              select: { netKg: true },
            },
          },
        },
      },
    })

    const totals = new Map<string, Prisma.Decimal>()

    for (const row of rows) {
      const net = row.registration.weighing?.netKg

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
          firstIsManual: true,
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
          secondIsManual: true,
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
