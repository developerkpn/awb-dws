import {
  type WeighingDoLine,
  type WeighingFirstData,
  type WeighingForm,
  type WeighingQueueItem,
  type WeighingSaved,
  type WeighingSecondData,
  type WeighingStep,
  type WeighingType,
} from '@awb/contracts'
import { CustomError, NotFoundError, ValidationError } from '@awb/server-core'
import type {
  Kg,
  QueuedRegistration,
  WeighingFormRow,
  WeighingQueueFilter,
} from '../../types/weighing'
import { env } from '../../config/env'
import repository, { Decimal, StageMovedError } from './weighbridge.repository'

const ZERO = new Decimal(0)
const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null)
const kg = (value: Kg | null | undefined) => value?.toString() ?? null

const STEP_OF_STAGE: Record<string, WeighingStep> = {
  wb_in: 'FIRST',
  wb_out: 'SECOND',
}

function presentQueued(row: QueuedRegistration): WeighingQueueItem {
  return {
    registrationId: row.id,
    registrationNumber: row.number,
    cardNumber: row.cardNumber,
    plateNumber: row.plateNumber,
    driverName: row.driverName,
    transporterName: row.transporterName,
    registeredAt: row.registeredAt.toISOString(),
    step: STEP_OF_STAGE[row.stageCode] ?? 'FIRST',
    weighingNumber: row.weighing?.number ?? null,
    firstWeightKg: kg(row.weighing?.firstWeightKg),
    firstWeighedAt: iso(row.weighing?.firstWeighedAt),
    dos: row.dos,
  }
}

/** Fixed kg deductions of a DO, and its percentage deductions, which apply to gross less tare. */
function deductionsOf(line: WeighingFormRow['dos'][number]) {
  let fixedKg = ZERO
  let percent = ZERO

  for (const deduction of line.deductions) {
    if (deduction.deductionKg) fixedKg = fixedKg.plus(deduction.deductionKg)
    else if (deduction.percent) percent = percent.plus(deduction.percent)
  }

  return {
    fixedKg,
    percent,
  }
}

/** The registration, open at the weighbridge stage the step needs, in 2X weighing. */
async function weighable(registrationId: string, step: WeighingStep) {
  const row = await repository.form(registrationId)

  if (!row) throw new NotFoundError('Registration not found')

  const stage = step === 'FIRST' ? 'wb_in' : 'wb_out'

  if (row.status !== 'ACTIVE' || row.stageCode !== stage)
    throw new CustomError(
      `${row.number} is not waiting for the ${step === 'FIRST' ? 'first' : 'second'} weight (stage ${row.stageCode}, ${row.status.toLowerCase()})`,
      409,
    )

  if (row.weighingType !== '2X')
    throw new CustomError(
      `${row.number} is ${row.weighingType} weighing; only 2X is supported`,
      422,
    )

  return row
}

async function outstanding(row: WeighingFormRow) {
  const doNumbers = row.dos.map((line) => line.doNumber)

  const [quantities, weighed] = await Promise.all([
    repository.doQuantities(doNumbers),
    repository.weighedNet(doNumbers, row.id),
  ])

  return new Map(
    doNumbers.map((doNumber) => {
      const quantity = quantities.get(doNumber)

      return [
        doNumber,
        {
          quantity: quantity ?? null,
          left: quantity ? quantity.minus(weighed.get(doNumber) ?? ZERO) : null,
        },
      ]
    }),
  )
}

async function nextStageOrFail(row: WeighingFormRow) {
  const next = await repository.nextStage(row.flowCode, row.stageCode)

  if (!next) throw new Error(`Flow ${row.flowCode} has no stage after ${row.stageCode}`)

  return next
}

function header(data: WeighingFirstData) {
  return {
    deliveryNote: data.deliveryNote,
    isDifferentEstate: data.isDifferentEstate,
    ticketRemark: data.ticketRemark,
    reportRemark: data.reportRemark,
    sealNumber: data.sealNumber,
    additionalInfo: data.additionalInfo,
  }
}

const reportDateOf = (value: string) => new Date(`${value}T00:00:00.000Z`)

function stillThere(error: unknown, row: WeighingFormRow): never {
  if (error instanceof StageMovedError)
    throw new CustomError(`${row.number} was weighed or moved by someone else; reload it`, 409)

  throw error
}

export default {
  async queue(filter: WeighingQueueFilter) {
    return (await repository.queue(filter)).map(presentQueued)
  },
  async form(registrationId: string): Promise<WeighingForm> {
    const row = await repository.form(registrationId)

    if (!row) throw new NotFoundError('Registration not found')

    const step = STEP_OF_STAGE[row.stageCode]

    if (row.status !== 'ACTIVE' || !step)
      throw new CustomError(`${row.number} is not at the weighbridge (stage ${row.stageCode})`, 409)

    const left = await outstanding(row)
    const weighing = row.weighing

    return {
      registrationId: row.id,
      registrationNumber: row.number,
      cardNumber: row.cardNumber,
      registeredAt: row.registeredAt.toISOString(),
      weighingType: row.weighingType as WeighingType,
      step,
      plateNumber: row.plateNumber,
      licenseNumber: row.licenseNumber,
      driverName: row.driverName,
      tankerNumber: row.tankerNumber,
      transporterCode: row.transporterCode,
      transporterName: row.transporterName,
      deliveryNote: row.deliveryNote,
      isDifferentEstate: row.isDifferentEstate,
      ticketRemark: row.ticketRemark,
      reportRemark: row.reportRemark,
      sealNumber: row.sealNumber,
      additionalInfo: row.additionalInfo,
      otherParty: row.hasOtherPartyWeight
        ? {
            reference: row.otherPartyReference,
            weighedAt: iso(row.otherPartyWeighedAt),
            grossKg: kg(row.otherPartyGross),
            tareKg: kg(row.otherPartyTare),
            netKg: kg(row.otherPartyNet),
          }
        : null,
      destinations: row.destinations,
      weighing: weighing
        ? {
            number: weighing.number,
            status: weighing.status as 'OPEN' | 'COMPLETED',
            reportDate: weighing.reportDate.toISOString().slice(0, 10),
            firstWeightKg: weighing.firstWeightKg.toString(),
            firstWeighedAt: weighing.firstWeighedAt.toISOString(),
            firstWeighedBy: weighing.firstWeighedBy.name,
            secondWeightKg: kg(weighing.secondWeightKg),
            secondWeighedAt: iso(weighing.secondWeighedAt),
            secondWeighedBy: weighing.secondWeighedBy?.name ?? null,
            grossKg: kg(weighing.grossKg),
            tareKg: kg(weighing.tareKg),
            deductionKg: kg(weighing.deductionKg),
            netKg: kg(weighing.netKg),
          }
        : null,
      dos: row.dos.map((line): WeighingDoLine => {
        const deduction = deductionsOf(line)
        const quantity = left.get(line.doNumber)

        return {
          lineNumber: line.lineNumber,
          transactionCode: line.transactionCode,
          transactionName: line.transactionName,
          doNumber: line.doNumber,
          piNumber: line.piNumber,
          commodityCode: line.commodityCode,
          commodityName: line.commodityName,
          contractNumber: line.contractNumber,
          relationCode: line.relationCode,
          relationName: line.relationName,
          transporterCode: line.transporterCode,
          estate: line.estate,
          quantityKg: kg(quantity?.quantity),
          outstandingKg: kg(quantity?.left),
          otherPartyNet: kg(line.otherPartyNet),
          deductions: line.deductions.map((item) => ({
            code: item.code,
            name: item.name,
            percent: kg(item.percent),
            deductionKg: kg(item.deductionKg),
            unitQuantity: kg(item.unitQuantity),
            isReturn: item.isReturn,
          })),
          deductionKg: deduction.fixedKg.toString(),
          deductionPercent: deduction.percent.toString(),
        }
      }),
      qualities: row.dos.flatMap((line) =>
        line.qualities.map((quality) => ({
          code: quality.code,
          name: quality.name,
          sapSpecification: quality.sapSpecification,
          estateValue: quality.estateValue,
          factoryValue: quality.factoryValue,
          isNetDeduction: quality.isNetDeduction,
        })),
      ),
    }
  },
  async first(
    registrationId: string,
    data: WeighingFirstData,
    operatorId: string,
  ): Promise<WeighingSaved> {
    const row = await weighable(registrationId, 'FIRST')

    if (row.weighing) throw new CustomError(`${row.number} already has its first weight`, 409)

    const nextStage = await nextStageOrFail(row)

    const saved = await repository
      .saveFirst({
        registrationId: row.id,
        numberPrefix: env.SITE_COMPANY_CODE + env.SITE_LOCATION_CODE,
        nextStage,
        header: header(data),
        reportDate: reportDateOf(data.reportDate),
        weightKg: new Decimal(data.weightKg),
        weighedAt: new Date(),
        operatorId,
      })
      .catch((error: unknown) => stillThere(error, row))

    return {
      registrationId: row.id,
      registrationNumber: row.number,
      weighingNumber: saved.number,
      step: 'FIRST',
      netKg: null,
      stageCode: nextStage,
    }
  },
  /**
   * Gross and tare are the larger and smaller of the two weights, so loading and unloading both work.
   * The net may not exceed what is left on the DO, for every operator; several DOs come later.
   */
  async second(
    registrationId: string,
    data: WeighingSecondData,
    operatorId: string,
  ): Promise<WeighingSaved> {
    const row = await weighable(registrationId, 'SECOND')
    const weighing = row.weighing

    if (!weighing || weighing.status !== 'OPEN')
      throw new CustomError(`${row.number} has no first weight to complete`, 409)

    const errors: Record<string, string[]> = {}
    const fail = (field: string, message: string) => (errors[field] ??= []).push(message)

    const line = row.dos[0]

    if (!line || row.dos.length > 1)
      throw new CustomError(
        `${row.number} has ${row.dos.length} DOs; weighing out more than one DO is not supported yet`,
        422,
      )

    const first = weighing.firstWeightKg
    const second = new Decimal(data.weightKg)
    const gross = Decimal.max(first, second)
    const tare = Decimal.min(first, second)

    if (gross.equals(tare))
      fail(
        'weightKg',
        `The second weight equals the first (${first.toString()} kg); the net would be 0`,
      )

    const deduction = deductionsOf(line)

    const deductionKg = deduction.fixedKg
      .plus(gross.minus(tare).times(deduction.percent).dividedBy(100))
      .toDecimalPlaces(3)

    const net = gross.minus(tare).minus(deductionKg)

    if (net.isNegative())
      fail('weightKg', `The deduction (${deductionKg.toString()} kg) is more than gross less tare`)

    const left = (await outstanding(row)).get(line.doNumber)?.left

    if (left && net.greaterThan(left))
      fail(
        'weightKg',
        `Net ${net.toString()} kg is more than the ${left.toString()} kg left on DO ${line.doNumber}`,
      )

    const qualityRows = new Map(line.qualities.map((quality) => [quality.code, quality]))

    for (const quality of data.qualities) {
      if (!qualityRows.has(quality.code))
        fail('qualities', `QC ${quality.code} is not on the QC list of DO ${line.doNumber}`)
    }

    if (Object.keys(errors).length) throw new ValidationError(errors)

    const nextStage = await nextStageOrFail(row)

    const saved = await repository
      .saveSecond({
        registrationId: row.id,
        nextStage,
        header: header(data),
        reportDate: reportDateOf(data.reportDate),
        weightKg: second,
        weighedAt: new Date(),
        operatorId,
        qualities: data.qualities.map((quality) => ({
          id: qualityRows.get(quality.code)?.id ?? '',
          factoryValue: quality.factoryValue,
        })),
        grossKg: gross,
        tareKg: tare,
        deductionKg,
        netKg: net,
      })
      .catch((error: unknown) => stillThere(error, row))

    return {
      registrationId: row.id,
      registrationNumber: row.number,
      weighingNumber: saved.number,
      step: 'SECOND',
      netKg: net.toString(),
      stageCode: nextStage,
    }
  },
}
