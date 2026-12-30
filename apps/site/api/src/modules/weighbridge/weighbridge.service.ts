import { t } from '@awb/i18n'
import { statusText } from '../../lib/status-text'
import {
  weighingFirstInput,
  type OperatorSession,
  type TicketReprintReason,
  type WeighbridgeIndicatorReading,
  type WeighbridgeReleaseData,
  type WeighingCancelled,
  type WeighingCorrection,
  type WeighingCorrectionData,
  type WeighingCorrectionField,
  type WeighingDoLine,
  type WeighingFirstData,
  type WeighingForm,
  type WeighingHoldInfo,
  type WeighingQueueItem,
  type WeighingQueueResult,
  type WeighingRecord,
  type WeighingSaved,
  type WeighingSecondData,
  type WeighingStep,
  type WeighingTareHistory,
  type WeighingTicket,
  type WeighingType,
} from '@awb/contracts'
import { CustomError, NotFoundError, ValidationError, savedText } from '@awb/server-core'
import type {
  DoDeduction,
  DoLimit,
  Kg,
  QueuedRegistration,
  TicketData,
  WeighingFormRow,
  WeighingHoldRow,
  WeighingQueueFilter,
} from '../../types/weighing'
import type { TruckOnWeighbridge } from '../../types/controller'
import type { LaneOutcome } from '../../types/lane'
import { bridgeSides, isUnmannedWeighbridge, unmannedWeighbridges } from '../../config/controllers'
import { env } from '../../config/env'
import type { WbLane } from '../../generated/prisma/client'
import { currentReading, readsEmpty } from '../../devices'
import { serialByKey } from '../../lib/serial'
import { lastScreenOf, publishScreen } from '../../realtime/lane-hub'
import cctvService, { streamUrl as detectorStreamUrl } from '../cctv/cctv.service'
import gateRepository from '../gate/gate.repository'
import journeyService from '../journey/journey.service'
import holdRepository from './hold.repository'
import { openBehind } from './lane.barrier'
import laneRepository, { HOLD_PHASES, isRecording } from './lane.repository'
import repository, { Decimal, ReprintReasonError, StageMovedError } from './weighbridge.repository'
import { ticketText } from './weighbridge.ticket'
import { parseStageFlags } from '../../lib/flow-helpers'
import { reportDayOf } from '../../lib/plant-time'

const ZERO = new Decimal(0)
const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null)
const kg = (value: Kg | null | undefined) => value?.toString() ?? null

const TARE_HISTORY_SIZE = 5
/** Trucks that come in empty: their weigh-in is the tare, checked against the plate's last tares. */
const TARE_CHECKED_TRANSACTIONS = new Set(['JUL'])

/** A weight that broke a limit: nothing was saved, and the hold waits for a manager or a security card. */
export class WeighingHeldError extends CustomError {
  readonly hold: WeighingHoldRow

  constructor(hold: WeighingHoldRow) {
    super(hold.message, 409)
    this.name = 'WeighingHeldError'
    this.hold = hold
  }
}

/** Sends an ended trip's truck off every lane still naming it; false when someone must look there. */
export async function freeLanes(
  registrationId: string,
  ended: string,
  retry = true,
): Promise<boolean> {
  const outcomes: LaneOutcome[] = []

  for (const row of await laneRepository.lanesOf(registrationId))
    outcomes.push(await backOffLane(registrationId, row, ended))

  const free = !outcomes.includes('stuck')

  if (!outcomes.includes('moved')) return free

  // The kiosk moved a lane on while recording the weight: look at them once more.
  return retry ? (await freeLanes(registrationId, ended, false)) && free : false
}

/**
 * Every way to end a trip early goes through here. Call it before the trip ends, while its tap still names a
 * manned weighbridge; the function it returns sends the truck back and is false when someone must look there.
 */
export async function sendBackAfterEnd(registrationId: string) {
  const manned = (await trucksOnWeighbridges()).find(
    (truck) => truck.registrationId === registrationId && truck.tapId,
  )

  return async (ended: string, isMannedOpened = false): Promise<boolean> => {
    // The trip has ended by now, so a failure here must not read as a failed cancel.
    try {
      const free = await freeLanes(registrationId, ended)

      if (!manned || isMannedOpened) return free

      const reading = currentReading(manned.usage)

      if (readsEmpty(reading)) return free

      const step = STEP_OF_STAGE[manned.stageCode] ?? 'FIRST'
      const behind = await openBehind(manned.usage, bridgeSides(step).entry)

      return free && !behind.needsHelp
    } catch (error) {
      console.error(`weighbridge of ended trip ${registrationId} not freed`, error)

      return false
    }
  }
}

async function backOffLane(
  registrationId: string,
  row: WbLane,
  ended: string,
): Promise<LaneOutcome> {
  const now = new Date()

  const waiting =
    HOLD_PHASES.includes(row.phase) ||
    isRecording(row, now) ||
    (row.phase !== 'FAULT' && row.expiresAt !== null && row.expiresAt > now)

  const reading = currentReading(row.lane)

  if (!waiting && readsEmpty(reading)) return 'free'

  // A weighed truck has normally left, unless its exit barrier never opened: the load may be another vehicle.
  if (!waiting && (await laneRepository.isWeighed(registrationId, row.step))) {
    const shown = lastScreenOf(row.lane)
    const shutIn = shown?.needsHelp && shown.journeyId === registrationId

    if (!shutIn) return reading ? 'stuck' : 'free'
  }

  // Without a reading nobody here knows whether the truck is still there: security decides on the spot.
  if (!waiting && !reading) {
    publishScreen({
      laneId: row.lane,
      phase: 'FAULT',
      journeyId: registrationId,
      message: `${ended} Timbangan tidak terbaca. Bila truk masih di timbangan, security tap kartu untuk membuka palang di belakang truk.`,
      needsHelp: true,
      at: new Date().toISOString(),
    })

    return 'stuck'
  }

  if (!(await laneRepository.endSession(row.lane, registrationId, row.phase, ended))) return 'moved'

  const behind = await openBehind(
    row.lane,
    bridgeSides(row.step === 'SECOND' ? 'SECOND' : 'FIRST').entry,
  )

  const message = `${ended} ${behind.text}`

  publishScreen({
    laneId: row.lane,
    phase: 'FAULT',
    journeyId: registrationId,
    message,
    needsHelp: behind.needsHelp,
    at: new Date().toISOString(),
  })

  return behind.needsHelp ? 'stuck' : 'free'
}

const weighbridges = () => env.SITE_WEIGHBRIDGES.split(',')

/** The weighbridge of this PC by `mst_controller.pc_ip`, or the plant's only one; null when unclear. */
async function weighbridgeOfPc(pcIp: string) {
  const listed = weighbridges()

  const matches = (pcIp ? await repository.weighbridgesOfPc(pcIp) : []).filter((code) =>
    listed.includes(code),
  )

  if (matches.length === 1) return matches[0] ?? null

  if (!matches.length && listed.length === 1) return listed[0] ?? null

  return null
}

async function weighbridgeOrFail(pcIp: string) {
  const code = await weighbridgeOfPc(pcIp)

  if (!code)
    throw new ValidationError({
      weighbridge: [
        t('weighbridge.pc_without_weighbridge', {
          pcIp: pcIp || t('weighbridge.unknown_address'),
        }),
      ],
    })

  return code
}

/** Only http(s) or same-site URLs without a login reach the browser; a camera's RTSP address never does. */
function browserStreamUrl(value: string | null) {
  const url = value?.trim()

  if (!url) return null

  if (url.startsWith('/') && !url.startsWith('//')) return url

  try {
    const parsed = new URL(url)

    return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password
      ? url
      : null
  } catch {
    return null
  }
}

/** One camera per barrier side, side A first: its own stream URL, else the CCTV detector's stream. */
async function camerasOf(weighbridge: string | null) {
  if (!weighbridge) return []

  const rows = await repository.camerasOf(weighbridge)
  const sides = [...new Set(rows.map((row) => row.wbSide ?? ''))]
  const detector = env.CCTV_ENABLED === 'true'

  return sides.map((side) => ({
    side,
    streamUrl:
      rows
        .filter((row) => row.wbSide === side)
        .map(
          (row) =>
            browserStreamUrl(row.cctvStreamUrl) ??
            (detector ? detectorStreamUrl(row.cctvStreamPort, side) : null),
        )
        .find(Boolean) ?? null,
  }))
}

/** The truck holding each weighbridge: its lane session if unmanned, else its unreleased tap-in. */
export async function trucksOnWeighbridges(): Promise<TruckOnWeighbridge[]> {
  const [taps, lanes, unmanned] = await Promise.all([
    gateRepository.findTrucksOnWeighbridges(),
    laneRepository.holders(new Date()),
    unmannedWeighbridges(),
  ])

  return [
    ...taps.filter((truck) => !unmanned.has(truck.usage)),
    ...lanes.filter((truck) => unmanned.has(truck.usage)),
  ]
}

/** The truck that holds a weighbridge now. */
async function truckOn(weighbridge: string | null) {
  if (!weighbridge) return null

  return (await trucksOnWeighbridges()).find((truck) => truck.usage === weighbridge) ?? null
}

/** A weight belongs to the truck on the scale: refused while another truck holds this weighbridge. */
async function scaleFreeOrFail(weighbridge: string, registrationId: string) {
  // An unmanned weighbridge is held by its lane session instead.
  if (await isUnmannedWeighbridge(weighbridge)) return

  const truck = await truckOn(weighbridge)

  if (truck && truck.registrationId !== registrationId)
    throw new CustomError(
      t('weighbridge.has_on_it_weigh', {
        weighbridge,
        plateNumber: truck.plateNumber,
        registrationNumber: truck.registrationNumber,
        weighbridge2: weighbridge,
      }),
      409,
    )
}

const isOutside = (value: Kg, range: { minKg: Kg; maxKg: Kg }) =>
  value.lessThan(range.minKg) || value.greaterThan(range.maxKg)

const tareChecked = (row: WeighingFormRow) =>
  row.dos.some((line) => TARE_CHECKED_TRANSACTIONS.has(line.transactionCode ?? ''))

function holdInfo(hold: WeighingHoldRow): WeighingHoldInfo {
  return {
    reason: hold.reason as WeighingHoldInfo['reason'],
    message: hold.message,
    weightKg: hold.weightKg.toString(),
    checkedKg: hold.checkedKg.toString(),
    limitMinKg: kg(hold.limitMinKg),
    limitMaxKg: kg(hold.limitMaxKg),
    heldAt: hold.capturedAt.toISOString(),
    atKiosk: hold.kioskLane !== null,
  }
}

const STEP_OF_STAGE: Record<string, WeighingStep> = {
  wb_in: 'FIRST',
  wb_out: 'SECOND',
}

function presentQueued(row: QueuedRegistration): WeighingQueueItem {
  return {
    registrationId: row.id,
    registrationNumber: row.number,
    cardNumber: row.cardNumber,
    queueTicketNumber: row.queueTicketNumber,
    plateNumber: row.plateNumber,
    driverName: row.driverName,
    transporterCode: row.transporterCode,
    transporterName: row.transporterName,
    otherPartyNet: kg(row.otherPartyNet),
    registeredAt: row.registeredAt.toISOString(),
    step: STEP_OF_STAGE[row.stageCode] ?? 'FIRST',
    weighingNumber: row.weighing?.number ?? null,
    firstWeightKg: kg(row.weighing?.firstWeightKg),
    firstWeighedAt: iso(row.weighing?.firstWeighedAt),
    firstWeighbridge: row.weighing?.firstWeighbridge || null,
    dos: row.dos,
  }
}

/** A registration whose weighing is complete, so its ticket can be printed. */
async function ticketable(registrationId: string) {
  const row = await repository.ticketSource(registrationId)

  if (!row) throw new NotFoundError(t('common.registration_not_found'))

  if (row.status === 'CANCELLED')
    throw new CustomError(t('weighbridge.was_cancelled', { number: row.number }), 409)

  if (row.weighing?.status !== 'COMPLETED')
    throw new CustomError(t('weighbridge.has_not_been_weighed_out', { number: row.number }), 409)

  return {
    ...row,
    weighing: row.weighing,
  }
}

/** Non-empty values once each, in DO order. */
function distinct(values: (string | null | undefined)[]) {
  return [
    ...new Set(values.map((value) => value?.trim()).filter((value): value is string => !!value)),
  ]
}

async function ticketData(
  row: Awaited<ReturnType<typeof ticketable>>,
  copyNumber: number,
  printedBy: string,
): Promise<TicketData> {
  const weighing = row.weighing
  const relationCodes = distinct(row.dos.map((item) => item.relationCode))
  const relations = await Promise.all(relationCodes.map((code) => repository.relation(code)))
  const received = (weighing.grossKg ?? ZERO).minus(weighing.tareKg ?? ZERO)
  const deduction = weighing.deductionKg ?? ZERO
  const otherPartyNet = row.hasOtherPartyWeight ? row.otherPartyNet : null

  return {
    company: {
      name: env.SITE_COMPANY_NAME,
      address: env.SITE_COMPANY_ADDRESS.split('|')
        .map((part) => part.trim())
        .filter(Boolean),
      isBondedZone: env.SITE_BONDED_ZONE === 'true',
      code: env.SITE_COMPANY_CODE,
      location: env.SITE_LOCATION_CODE,
    },
    reference: weighing.number,
    reportDate: weighing.reportDate,
    doNumbers: distinct(row.dos.map((item) => item.doNumber)),
    contractNumbers: distinct(row.dos.map((item) => item.contractNumber)),
    piNumbers: distinct(row.dos.map((item) => item.piNumber)),
    relationNames: distinct(
      row.dos.map(
        (item) =>
          item.relationName ?? relations[relationCodes.indexOf(item.relationCode ?? '')]?.name,
      ),
    ),
    relationAddresses: distinct(relations.map((relation) => relation?.city)),
    deliveryNote: row.deliveryNote,
    commodities: distinct(row.dos.map((item) => item.commodityName ?? item.commodityCode)),
    transactionTypes: distinct(
      // The name alone (PEMBELIAN, PENJUALAN); the code only when the type has no name.
      row.dos.map((item) => item.transactionName ?? item.transactionCode),
    ),
    ticketRemark: row.ticketRemark,
    additionalInfo: row.additionalInfo,
    otherPartyNetKg: kg(otherPartyNet),
    otherPartyDate: row.hasOtherPartyWeight ? row.otherPartyWeighedAt : null,
    poNumbers: distinct(row.dos.map((item) => item.poNumber)),
    stoNumbers: distinct(row.dos.map((item) => item.stoNumber)),
    doShares: row.dos.map((item) => ({
      doNumber: item.doNumber,
      receivedKg: kg(item.receivedKg),
      deductedKg: kg(item.deductedKg),
      netKg: kg(item.netKg),
    })),
    weights: {
      firstWeighedAt: weighing.firstWeighedAt,
      secondWeighedAt: weighing.secondWeighedAt,
      grossKg: kg(weighing.grossKg),
      tareKg: kg(weighing.tareKg),
      receivedKg: received.toString(),
      deductionKg: kg(weighing.deductionKg),
      deductionPercent: received.isZero()
        ? '0'
        : deduction.dividedBy(received).times(100).toDecimalPlaces(2).toString(),
      netKg: kg(weighing.netKg),
      differenceKg:
        otherPartyNet && weighing.netKg ? weighing.netKg.minus(otherPartyNet).toString() : '0',
    },
    transport: {
      plateNumber: row.plateNumber,
      tankerNumber: row.tankerNumber,
      driverName: row.driverName,
      licenseNumber: row.licenseNumber,
      transporterCode: row.transporterCode,
      transporterName: row.transporterName,
      sealNumber: row.sealNumber,
    },
    container: row.containerNumber
      ? {
          containerNumber: row.containerNumber,
          sealNumber: row.containerSealNumber,
        }
      : null,
    qualities: row.dos.flatMap((item) =>
      item.qualities.map((quality) => ({
        code: quality.code,
        name: quality.name,
        estateValue: quality.estateValue,
        factoryValue: quality.factoryValue,
      })),
    ),
    copyNumber,
    preparedBy: weighing.secondWeighedBy?.name ?? weighing.firstWeighedBy.name,
    printedBy,
    printedAt: new Date(),
  }
}

async function presentTicket(
  row: Awaited<ReturnType<typeof ticketable>>,
  copyNumber: number,
  printed: boolean,
  operatorId: string,
): Promise<WeighingTicket> {
  const operator = await repository.operatorName(operatorId)

  return {
    registrationId: row.id,
    registrationNumber: row.number,
    weighingNumber: row.weighing.number,
    plateNumber: row.plateNumber,
    copyNumber,
    printed,
    awaitingCheckOut: row.status === 'ACTIVE' && row.stageCode === 'regist_out',
    weights: {
      firstWeightKg: kg(row.weighing.firstWeightKg) ?? '0',
      firstWeighedAt: row.weighing.firstWeighedAt.toISOString(),
      secondWeightKg: kg(row.weighing.secondWeightKg),
      secondWeighedAt: iso(row.weighing.secondWeighedAt),
      receivedKg: (row.weighing.grossKg ?? ZERO).minus(row.weighing.tareKg ?? ZERO).toString(),
      deductionKg: kg(row.weighing.deductionKg) ?? '0',
      netKg: kg(row.weighing.netKg) ?? '0',
    },
    dos: row.dos.map((item) => ({
      doNumber: item.doNumber,
      receivedKg: kg(item.receivedKg),
      deductedKg: kg(item.deductedKg),
      netKg: kg(item.netKg),
    })),
    text: ticketText(await ticketData(row, copyNumber, operator?.name ?? '')),
    details: detailsOf(row),
    corrections: row.weighing.corrections.map((correction): WeighingCorrection => ({
      correctedAt: correction.correctedAt.toISOString(),
      correctedBy: correction.correctedBy.name,
      reason: correction.reason,
      changes: JSON.parse(correction.changes) as WeighingCorrection['changes'],
    })),
  }
}

/** The header fields a correction may change, as they are now. */
function detailsOf(row: Awaited<ReturnType<typeof ticketable>>): WeighingTicket['details'] {
  return {
    reportDate: row.weighing.reportDate.toISOString().slice(0, 10),
    deliveryNote: row.deliveryNote ?? '',
    ticketRemark: row.ticketRemark ?? '',
    reportRemark: row.reportRemark ?? '',
    sealNumber: row.sealNumber ?? '',
    additionalInfo: row.additionalInfo ?? '',
  }
}

/**
 * The plate's last completed tares, newest first. With a full history, their lowest and highest (the
 * reference) and that range widened by the margin (what a JUL tare must fall in).
 */
async function lastTares(plateNumber: string, exceptRegistrationId: string) {
  const rows = await repository.tareHistory(plateNumber, exceptRegistrationId, TARE_HISTORY_SIZE)

  const records = rows.flatMap((item) =>
    item.tareKg && item.secondWeighedAt
      ? [
          {
            weighingNumber: item.number,
            weighedAt: item.secondWeighedAt.toISOString(),
            tareKg: item.tareKg.toString(),
          },
        ]
      : [],
  )

  const tares = records.map((item) => new Decimal(item.tareKg))
  const margin = new Decimal(env.WB_TARE_MARGIN_KG)

  const reference = tares.length
    ? {
        minKg: Decimal.min(...tares),
        maxKg: Decimal.max(...tares),
      }
    : null

  return {
    records,
    reference,
    allowed:
      reference && tares.length >= TARE_HISTORY_SIZE
        ? {
            minKg: reference.minKg.minus(margin),
            maxKg: reference.maxKg.plus(margin),
          }
        : null,
    margin,
  }
}

async function tareHistoryOf(row: WeighingFormRow): Promise<WeighingTareHistory> {
  const { records, allowed, margin } = await lastTares(row.plateNumber, row.id)

  return {
    records,
    range: allowed
      ? {
          minKg: allowed.minKg.toString(),
          maxKg: allowed.maxKg.toString(),
        }
      : null,
    marginKg: margin.toString(),
    isChecked: allowed !== null && tareChecked(row) && row.stageCode === 'wb_in',
  }
}

/** The DO's fixed deduction in kg and its percentage, which applies to its share of gross less tare. */
function deductionsOf(line: WeighingFormRow['dos'][number]): DoDeduction {
  return {
    fixedKg: line.deductionKg ?? ZERO,
    percent: line.deductionPercent ?? ZERO,
  }
}

const NO_DEDUCTION: DoDeduction = {
  fixedKg: ZERO,
  percent: ZERO,
}

const deductionOn = (receivedKg: Kg, deduction: DoDeduction) =>
  deduction.fixedKg.plus(receivedKg.times(deduction.percent).dividedBy(100)).toDecimalPlaces(3)

/** The registration, open at the weighbridge stage the step needs, in 2X weighing. */
async function weighable(registrationId: string, step: WeighingStep) {
  const row = await repository.form(registrationId)

  if (!row) throw new NotFoundError(t('common.registration_not_found'))

  const stage = step === 'FIRST' ? 'wb_in' : 'wb_out'

  if (row.status !== 'ACTIVE' || row.stageCode !== stage)
    throw new CustomError(
      t(
        step === 'FIRST'
          ? 'weighbridge.not_waiting_for_first_weight'
          : 'weighbridge.not_waiting_for_second_weight',
        {
          number: row.number,
          stage: row.stageCode,
          status: statusText(row.status),
        },
      ),
      409,
    )

  if (row.weighingType !== '2X')
    throw new CustomError(
      t('weighbridge.is_weighing_only_2x', {
        number: row.number,
        weighingType: row.weighingType,
      }),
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

  if (!next)
    throw new Error(
      t('weighbridge.flow_has_no_stage_after', {
        flowCode: row.flowCode,
        stageCode: row.stageCode,
      }),
    )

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

/** A weight is saved now, on the report day of now. */
const oneAtATime = serialByKey()

function weighedNow() {
  const weighedAt = new Date()

  return {
    weighedAt,
    reportDate: reportDateOf(reportDayOf(weighedAt)),
  }
}

/** CCTV at the weigh instant: a minor fault is weighed again; a major one keeps the weight and waits for a manager. */
async function cctvAt(row: WeighingFormRow, step: WeighingStep, weighedAt: Date) {
  const check = await cctvService.checkWeighing(row.id, step === 'FIRST' ? 'IN' : 'OUT', weighedAt)

  await journeyService.record({
    registrationId: row.id,
    event: 'CCTV_CHECKED',
    source: 'SYSTEM',
    message: check.message || null,
    detail: {
      step,
      status: check.status,
      needsManager: check.needsManager,
    },
  })

  if (check.status === 'not_positioned' || (check.status === 'invalid' && !check.needsManager))
    throw new CustomError(check.message, 409)

  return {
    held: check.status === 'invalid',
    message: check.message || null,
  }
}

/** A console weight on an unmanned weighbridge bypasses the kiosk and its checks, so it needs a reason. */
async function manualReasonOrFail(weighbridge: string, reason: string, kioskLane?: string) {
  if (kioskLane || !(await isUnmannedWeighbridge(weighbridge))) return null

  if (reason.length < 3)
    throw new ValidationError({
      manualReason: [t('weighbridge.weighs_unmanned_enter_why', { weighbridge })],
    })

  return reason
}

function stillThere(error: unknown, row: WeighingFormRow): never {
  if (error instanceof StageMovedError)
    throw new CustomError(t('weighbridge.was_weighed_or_moved', { number: row.number }), 409)

  throw error
}

function dosOrFail(row: WeighingFormRow) {
  if (!row.dos.length)
    throw new CustomError(t('weighbridge.has_no_do_to_weigh', { number: row.number }), 422)
}

/**
 * What a DO may take at weigh out: a sale up to its loading note plan plus the DO's over-delivery
 * tolerance, any other DO up to what is left on it.
 */
function limitOf(line: WeighingFormRow['dos'][number], leftKg: Kg | null): DoLimit {
  const planned = line.loadingNotePlannedKg
  const planKg = planned ?? leftKg

  return {
    id: line.id,
    doNumber: line.doNumber,
    planKg: planKg && Decimal.max(planKg, ZERO),
    toleranceKg: planned
      ? planned
          .times(line.overDeliveryPercent ?? ZERO)
          .dividedBy(100)
          .toDecimalPlaces(3)
      : ZERO,
  }
}

async function doLimits(row: WeighingFormRow) {
  const left = await outstanding(row)

  return row.dos.map((line) => limitOf(line, left.get(line.doNumber)?.left ?? null))
}

/** The net fills each DO to its plan in DO order, then each DO's tolerance in the same order. */
function fillDos(net: Kg, limits: DoLimit[]) {
  let rest = net

  const take = (room: Kg | null) => {
    const taken = room === null ? rest : Decimal.min(rest, room)

    rest = rest.minus(taken)

    return taken
  }

  const planned = limits.map((limit) => take(limit.planKg))

  const shares = limits.map((limit, index) =>
    (planned[index] ?? ZERO).plus(take(limit.toleranceKg)),
  )

  return {
    shares,
    overKg: rest,
  }
}

/**
 * Splits gross less tare over the DOs. One DO takes it all and its limit applies to the net; with
 * several, gross less tare fills them in order and each DO takes its own deduction from its share.
 */
function splitDos(receivedKg: Kg, limits: DoLimit[], deductions: DoDeduction[]) {
  if (limits.length === 1) {
    const deductedKg = deductionOn(receivedKg, deductions[0] ?? NO_DEDUCTION)
    const netKg = receivedKg.minus(deductedKg)

    return {
      shares: [
        {
          receivedKg,
          deductedKg,
          netKg,
        },
      ],
      deductedKg,
      netKg,
      overKg: fillDos(Decimal.max(netKg, ZERO), limits).overKg,
    }
  }

  const { shares, overKg } = fillDos(receivedKg, limits)

  const split = shares.map((share, index) => {
    // A DO that takes nothing from this truck takes no deduction either.
    const deductedKg = share.isZero() ? ZERO : deductionOn(share, deductions[index] ?? NO_DEDUCTION)

    return {
      receivedKg: share,
      deductedKg,
      netKg: share.minus(deductedKg),
    }
  })

  const deductedKg = split.reduce((sum, share) => sum.plus(share.deductedKg), ZERO)

  return {
    shares: split,
    deductedKg,
    netKg: receivedKg.minus(deductedKg),
    overKg,
  }
}

const doList = (limits: DoLimit[]) =>
  limits.length > 1
    ? `DOs ${limits.map((limit) => limit.doNumber).join(', ')}`
    : `DO ${limits[0]?.doNumber ?? ''}`

/** A kiosk weigh-out over its DOs is held, not saved, until a security card sends the truck back. */
async function holdOverDo(
  row: WeighingFormRow,
  data: WeighingSecondData,
  held: {
    weighbridge: string
    operatorId: string
    kioskLane: string
    manualReason: string | null
  },
  weightKg: Kg,
  netKg: Kg,
  allowedKg: Kg,
  limits: DoLimit[],
): Promise<never> {
  const hold = await holdRepository.create(
    {
      registrationId: row.id,
      step: 'SECOND',
      reason: 'OVER_DO',
      ...held,
      weightKg,
      checkedKg: netKg,
      limitMinKg: null,
      limitMaxKg: allowedKg,
      message: savedText('weighbridge.over_do_weighs_out', {
        plateNumber: row.plateNumber,
        netKg: netKg.toString(),
        allowedKg: allowedKg.toString(),
        limits: doList(limits),
      }),
      header: JSON.stringify(data),
      capturedAt: new Date(),
    },
    null,
  )

  await recordHeld(hold)

  throw new WeighingHeldError(hold)
}

/** Saves a first weight that passed its checks, or one a manager approved (`isOverTare`). */
async function commitFirst(
  row: WeighingFormRow,
  data: WeighingFirstData,
  save: {
    weighbridge: string
    operatorId: string
    kioskLane: string | null
    manualReason: string | null
    isOverTare: boolean
    weighedAt: Date
  },
): Promise<WeighingSaved> {
  const [nextStage, tares] = await Promise.all([
    nextStageOrFail(row),
    lastTares(row.plateNumber, row.id),
  ])

  const cctv = await cctvAt(row, 'FIRST', save.weighedAt)
  const stageCode = cctv.held ? 'wb_in' : nextStage

  const saved = await repository
    .saveFirst({
      registrationId: row.id,
      numberPrefix: env.SITE_COMPANY_CODE + env.SITE_LOCATION_CODE,
      nextStage: stageCode,
      header: header(data),
      weighedAt: save.weighedAt,
      reportDate: reportDateOf(reportDayOf(save.weighedAt)),
      weighbridge: save.weighbridge,
      weightKg: new Decimal(data.weightKg),
      referenceTare: {
        minKg: tares.reference?.minKg ?? null,
        maxKg: tares.reference?.maxKg ?? null,
        count: tares.records.length,
      },
      isOverTare: save.isOverTare,
      operatorId: save.operatorId,
      isManual: !save.kioskLane,
      manualReason: save.manualReason,
    })
    .catch((error: unknown) => stillThere(error, row))

  await journeyService.record({
    registrationId: row.id,
    event: 'WEIGHED_IN',
    source: save.kioskLane ? 'KIOSK' : 'CONSOLE',
    fromStageCode: 'wb_in',
    doneBy: save.operatorId,
    weighbridge: save.weighbridge,
    weightKg: data.weightKg,
    message: cctv.message,
    detail: {
      weighingNumber: saved.number,
      weighedAt: save.weighedAt.toISOString(),
      manualReason: save.manualReason,
      isOverTare: save.isOverTare,
      cctvHeld: cctv.held,
    },
  })

  return {
    registrationId: row.id,
    registrationNumber: row.number,
    weighingNumber: saved.number,
    step: 'FIRST',
    netKg: null,
    isOverTare: save.isOverTare,
    stageCode,
    cctvMessage: cctv.message,
  }
}

function recordHeld(hold: WeighingHoldRow) {
  return journeyService.record({
    registrationId: hold.registrationId,
    event: 'WEIGHING_HELD',
    source: hold.kioskLane ? 'KIOSK' : 'CONSOLE',
    doneBy: hold.operatorId,
    weighbridge: hold.weighbridge,
    weightKg: hold.weightKg,
    message: hold.message,
    detail: {
      holdId: hold.id,
      reason: hold.reason,
      step: hold.step,
      checkedKg: hold.checkedKg.toString(),
      limitMinKg: kg(hold.limitMinKg),
      limitMaxKg: kg(hold.limitMaxKg),
      managerCheckId: hold.managerCheckId,
    },
  })
}

/** Nothing is weighed while a held weight waits for its decision. */
async function notHeldOrFail(row: WeighingFormRow) {
  const hold = await holdRepository.pendingOf(row.id)

  if (!hold) return

  const deciders = [
    hold.managerCheckId && t('weighbridge.a_manager'),
    hold.kioskLane && t('weighbridge.a_security_card_at'),
  ]

  throw new CustomError(
    t('weighbridge.is_held', {
      number: row.number,
      message: hold.message,
      deciders: deciders.filter(Boolean).join(t('common.or')),
    }),
    409,
  )
}

/** A JUL tare outside the plate's last tares is held, not saved: a manager or a security card decides. */
async function holdOverTare(
  row: WeighingFormRow,
  data: WeighingFirstData,
  held: {
    weighbridge: string
    operatorId: string
    kioskLane: string | null
    manualReason: string | null
  },
) {
  if (!tareChecked(row)) return

  const { allowed, margin } = await lastTares(row.plateNumber, row.id)
  const tare = new Decimal(data.weightKg)

  if (!allowed || !isOutside(tare, allowed)) return

  const range = `${allowed.minKg.toString()}–${allowed.maxKg.toString()} kg`

  const hold = await holdRepository.create(
    {
      registrationId: row.id,
      step: 'FIRST',
      reason: 'OVER_TARE',
      ...held,
      weightKg: tare,
      checkedKg: tare,
      limitMinKg: allowed.minKg,
      limitMaxKg: allowed.maxKg,
      message: savedText('weighbridge.over_tare_weighs_in_empty', {
        plateNumber: row.plateNumber,
        tare: tare.toString(),
        range,
        count: TARE_HISTORY_SIZE,
        margin: margin.isZero() ? '' : ` ± ${margin.toString()} kg`,
      }),
      header: JSON.stringify(data),
      capturedAt: new Date(),
    },
    {
      flowCode: row.flowCode,
      stageCode: 'wb_in',
      cycleCount: row.cycleCount,
      retryCounter: row.retryCounter,
    },
  )

  await recordHeld(hold)

  throw new WeighingHeldError(hold)
}

export default {
  async queue(filter: WeighingQueueFilter, pcIp: string): Promise<WeighingQueueResult> {
    const [{ items, total, groups }, weighbridge] = await Promise.all([
      repository.queue(filter),
      weighbridgeOfPc(pcIp),
    ])

    const truck = await truckOn(weighbridge)

    const counts: WeighingQueueResult['counts'] = {
      FIRST: 0,
      SECOND: 0,
    }

    for (const group of groups) {
      const step = STEP_OF_STAGE[group.stageCode]

      if (step) counts[step] += group._count._all
    }

    return {
      items: items.map(presentQueued),
      total,
      counts,
      weighbridge,
      onScale: truck && {
        registrationId: truck.registrationId,
        registrationNumber: truck.registrationNumber,
        plateNumber: truck.plateNumber,
        step: STEP_OF_STAGE[truck.stageCode] ?? null,
        tappedAt: truck.tappedAt.toISOString(),
        lanePhase: truck.lanePhase,
      },
      pcIp,
    }
  },
  /** Frees this PC's weighbridge from a truck that tapped in but leaves without a weight. */
  /** The weight for the console form, under the same limits as a kiosk capture; saving stays with the operator. */
  async readIndicator(pcIp: string): Promise<WeighbridgeIndicatorReading> {
    const weighbridge = await weighbridgeOrFail(pcIp)
    const reading = currentReading(weighbridge)

    if (!reading)
      throw new CustomError(t('weighbridge.the_indicator_of_is_not', { weighbridge }), 409)

    if (reading.kg < env.WB_MIN_CAPTURE_KG)
      throw new CustomError(
        t('weighbridge.the_indicator_of_reads_kg', {
          weighbridge,
          kg: reading.kg,
        }),
        409,
      )

    if (reading.kg > env.WB_MAX_CAPTURE_KG)
      throw new CustomError(
        t('weighbridge.the_indicator_of_reads_kg_more', {
          weighbridge,
          kg: reading.kg,
        }),
        409,
      )

    if (!reading.stable) throw new CustomError(t('weighbridge.the_weight_is_still_moving'), 409)

    return {
      weighbridge,
      weightKg: String(Math.round(reading.kg * 1000) / 1000),
      readAt: new Date(reading.at).toISOString(),
    }
  },

  async release(input: WeighbridgeReleaseData, pcIp: string, releasedBy: string) {
    const weighbridge = await weighbridgeOrFail(pcIp)
    const truck = await truckOn(weighbridge)

    if (!truck || truck.registrationId !== input.registrationId)
      throw new CustomError(t('weighbridge.is_no_longer_held', { weighbridge }), 409)

    if (!truck.tapId)
      throw new CustomError(t('weighbridge.weighs_unmanned_its_lane_frees', { weighbridge }), 409)

    if (await holdRepository.pendingOf(truck.registrationId))
      throw new CustomError(
        t('weighbridge.is_held_over_a_limit', { plateNumber: truck.plateNumber }),
        409,
      )

    const { count } = await gateRepository.releaseTap(truck.tapId, releasedBy, input.reason)

    if (!count)
      throw new CustomError(t('weighbridge.was_released_at_the_same', { weighbridge }), 409)

    await journeyService.record({
      registrationId: truck.registrationId,
      event: 'WEIGHBRIDGE_RELEASED',
      source: 'CONSOLE',
      actor: releasedBy,
      weighbridge,
      message: input.reason,
    })

    return {
      weighbridge,
      registrationNumber: truck.registrationNumber,
      plateNumber: truck.plateNumber,
    }
  },
  /** Preview: the copy number shown is the one the next print most likely gets. */
  async ticket(registrationId: string, operatorId: string) {
    const row = await ticketable(registrationId)

    return presentTicket(row, row.weighing.ticketPrintCount + 1, false, operatorId)
  },
  async printTicket(
    registrationId: string,
    reason: TicketReprintReason | undefined,
    operatorId: string,
  ) {
    const row = await ticketable(registrationId)

    const copyNumber = await repository
      .recordTicketPrint(row.weighing.id, operatorId, reason)
      .catch((error: unknown) => {
        if (error instanceof ReprintReasonError)
          throw new ValidationError({
            reason: [t('weighbridge.pick_why_the_ticket')],
          })

        throw error
      })

    await journeyService.record({
      registrationId: row.id,
      event: 'TICKET_PRINTED',
      source: 'CONSOLE',
      doneBy: operatorId,
      message: reason ?? null,
      detail: { copyNumber },
    })

    return presentTicket(row, copyNumber, true, operatorId)
  },
  /** Batal from the weighbridge list: admin only, any time before the second weight; frees the card. */
  async cancel(
    registrationId: string,
    reason: string,
    operator: OperatorSession,
  ): Promise<WeighingCancelled> {
    if (operator.role !== 'ADMIN')
      throw new CustomError(t('weighbridge.only_an_admin_can_cancel'), 403)

    const operatorId = operator.id
    const row = await repository.form(registrationId)

    if (!row) throw new NotFoundError(t('common.registration_not_found'))

    if (row.status !== 'ACTIVE' && row.status !== 'ON_HOLD')
      throw new CustomError(
        t('weighbridge.cannot_be_cancelled', {
          number: row.number,
          status: statusText(row.status),
        }),
        409,
      )

    if (row.weighing && row.weighing.status !== 'OPEN')
      throw new CustomError(
        t('weighbridge.was_already_weighed_out_correct', { number: row.number }),
        409,
      )

    const sendBack = await sendBackAfterEnd(row.id)

    const saved = await repository
      .cancel({
        registrationId: row.id,
        operatorId,
        reason,
        cancelledAt: new Date(),
      })
      .catch((error: unknown) => stillThere(error, row))

    await journeyService.record({
      registrationId: row.id,
      event: 'WEIGHING_CANCELLED',
      source: 'CONSOLE',
      doneBy: operatorId,
      message: reason,
      detail: {
        weighingNumber: saved?.number ?? null,
      },
    })

    const isFreed = await sendBack('Truk dibatalkan petugas.')

    return {
      registrationId: row.id,
      registrationNumber: row.number,
      weighingNumber: saved?.number ?? null,
      needsLaneCheck: !isFreed,
    }
  },
  /** Corrects the header after the second weight and keeps each change with its reason. */
  async correct(registrationId: string, data: WeighingCorrectionData, operatorId: string) {
    const row = await ticketable(registrationId)
    const before = detailsOf(row)
    const { reason, ...after } = data

    const changes = (Object.keys(before) as WeighingCorrectionField[])
      .filter((field) => before[field] !== after[field])
      .map((field) => ({
        field,
        before: before[field] || null,
        after: after[field] || null,
      }))

    if (!changes.length) throw new CustomError(t('weighbridge.nothing_was_changed'), 422)

    await repository.correct({
      registrationId: row.id,
      weighingId: row.weighing.id,
      operatorId,
      reason,
      header: {
        deliveryNote: after.deliveryNote,
        ticketRemark: after.ticketRemark,
        reportRemark: after.reportRemark,
        sealNumber: after.sealNumber,
        additionalInfo: after.additionalInfo,
      },
      reportDate: reportDateOf(after.reportDate),
      changes,
    })

    await journeyService.record({
      registrationId: row.id,
      event: 'TICKET_CORRECTED',
      source: 'CONSOLE',
      doneBy: operatorId,
      message: reason,
      detail: { changes },
    })

    const corrected = await ticketable(registrationId)

    return presentTicket(corrected, corrected.weighing.ticketPrintCount + 1, false, operatorId)
  },
  async form(registrationId: string, pcIp = ''): Promise<WeighingForm> {
    const row = await repository.form(registrationId)

    if (!row) throw new NotFoundError(t('common.registration_not_found'))

    const step = STEP_OF_STAGE[row.stageCode]

    if (row.status !== 'ACTIVE' || !step)
      throw new CustomError(
        t('weighbridge.is_not_at_the_weighbridge', {
          number: row.number,
          stageCode: row.stageCode,
        }),
        409,
      )

    const [left, tareHistory, weighbridge, hold] = await Promise.all([
      outstanding(row),
      tareHistoryOf(row),
      weighbridgeOfPc(pcIp),
      holdRepository.pendingOf(row.id),
    ])

    const cameras = await camerasOf(weighbridge)

    const weighing = row.weighing

    return {
      registrationId: row.id,
      registrationNumber: row.number,
      hasDriverPhoto: row.photos.some((photo) => photo.kind === 'DRIVER'),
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
            deductionKg: kg(row.otherPartyDeduction),
            netKg: kg(row.otherPartyNet),
          }
        : null,
      weighing: weighing
        ? {
            number: weighing.number,
            status: weighing.status as WeighingRecord['status'],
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
            firstWeighbridge: weighing.firstWeighbridge,
            secondWeighbridge: weighing.secondWeighbridge,
            isOverTare: weighing.isOverTare,
          }
        : null,
      reportDate: reportDayOf(new Date()),
      weighbridge,
      isUnmannedLane: await isUnmannedWeighbridge(weighbridge),
      pcIp,
      cameras,
      tareHistory,
      hold: hold && holdInfo(hold),
      dos: row.dos.map((line): WeighingDoLine => {
        const deduction = deductionsOf(line)
        const quantity = left.get(line.doNumber)
        const limit = limitOf(line, quantity?.left ?? null)

        return {
          lineNumber: line.lineNumber,
          transactionCode: line.transactionCode,
          transactionName: line.transactionName,
          doNumber: line.doNumber,
          poNumber: line.poNumber,
          poItem: line.poItem,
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
          loadingNoteNumber: line.loadingNoteNumber,
          loadingNotePlannedKg: kg(line.loadingNotePlannedKg),
          overDeliveryPercent: kg(line.overDeliveryPercent),
          limitKg: kg(limit.planKg?.plus(limit.toleranceKg)),
          receivedKg: kg(line.receivedKg),
          deductedKg: kg(line.deductedKg),
          netKg: kg(line.netKg),
          otherPartyNet: kg(line.otherPartyNet),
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
    pcIp: string,
    /** The unmanned lane that captured the weight from its indicator; the console leaves it out. */
    kioskLane?: string,
  ): Promise<WeighingSaved> {
    // One save per truck at a time: a double submit must not run the CCTV check twice.
    return oneAtATime(registrationId, async () => {
      const row = await weighable(registrationId, 'FIRST')

      if (row.weighing)
        throw new CustomError(
          row.cctvValidation === false
            ? t('weighbridge.already_has_its_first_weight', { number: row.number })
            : t('weighbridge.already_has_its_first_weight_with_number', { number: row.number }),
          409,
        )

      await notHeldOrFail(row)

      const weighbridge = kioskLane ?? (await weighbridgeOrFail(pcIp))
      const manualReason = await manualReasonOrFail(weighbridge, data.manualReason, kioskLane)

      await scaleFreeOrFail(weighbridge, row.id)

      dosOrFail(row)

      const save = {
        weighbridge,
        operatorId,
        kioskLane: kioskLane ?? null,
        manualReason,
      }

      await holdOverTare(row, data, save)

      return commitFirst(row, data, {
        ...save,
        isOverTare: false,
        weighedAt: new Date(),
      })
    })
  },
  /** A manager approved a held first weight: it is saved as captured, marked over tare. */
  async firstFromHold(hold: WeighingHoldRow): Promise<WeighingSaved> {
    return oneAtATime(hold.registrationId, async () => {
      const row = await weighable(hold.registrationId, 'FIRST')

      if (row.weighing)
        throw new CustomError(
          t('weighbridge.already_has_its_first_weight_with_number', { number: row.number }),
          409,
        )

      return commitFirst(row, weighingFirstInput.parse(JSON.parse(hold.header)), {
        weighbridge: hold.weighbridge,
        operatorId: hold.operatorId,
        kioskLane: hold.kioskLane,
        manualReason: hold.manualReason,
        isOverTare: true,
        weighedAt: hold.capturedAt,
      })
    })
  },
  /**
   * Gross and tare are the larger and smaller of the two weights, so loading and unloading both work.
   * The net fills the DOs in order and may not exceed their limits (`doLimits`), for every operator.
   */
  async second(
    registrationId: string,
    data: WeighingSecondData,
    operatorId: string,
    pcIp: string,
    /** The unmanned lane that captured the weight from its indicator; the console leaves it out. */
    kioskLane?: string,
  ): Promise<WeighingSaved> {
    // One save per truck at a time: a double submit must not run the CCTV check twice.
    return oneAtATime(registrationId, async () => {
      const row = await weighable(registrationId, 'SECOND')
      const weighing = row.weighing

      if (!weighing || weighing.status !== 'OPEN')
        throw new CustomError(
          row.cctvValidationOut === false
            ? t('weighbridge.already_has_its_second_weight', { number: row.number })
            : t('weighbridge.has_no_first_weight', { number: row.number }),
          409,
        )

      await notHeldOrFail(row)

      const weighbridge = kioskLane ?? (await weighbridgeOrFail(pcIp))
      const manualReason = await manualReasonOrFail(weighbridge, data.manualReason, kioskLane)

      await scaleFreeOrFail(weighbridge, row.id)

      const errors: Record<string, string[]> = {}
      const fail = (field: string, message: string) => (errors[field] ??= []).push(message)

      dosOrFail(row)

      const first = weighing.firstWeightKg
      const second = new Decimal(data.weightKg)
      const gross = Decimal.max(first, second)
      const tare = Decimal.min(first, second)

      // A rejected truck still weighs out but leaves with its load: equal weights are expected, nothing is deducted.
      const rejected = parseStageFlags(row.stageFlags).is_rejected === true

      if (gross.equals(tare) && !rejected)
        fail(
          'weightKg',
          t('weighbridge.the_second_weight_equals', {
            first: first.toString(),
          }),
        )

      const limits = await doLimits(row)

      const split = splitDos(gross.minus(tare), limits, rejected ? [] : row.dos.map(deductionsOf))

      const { shares, overKg } = split
      const deductionKg = split.deductedKg
      const net = split.netKg
      const allowedKg = net.minus(overKg)

      shares.forEach((share, index) => {
        if (!share.netKg.isNegative()) return

        fail(
          'weightKg',
          limits.length === 1
            ? t('weighbridge.the_deduction_kg_is_more', {
                deductionKg: deductionKg.toString(),
              })
            : t('weighbridge.the_deduction_on_do_kg', {
                doNumber: limits[index]?.doNumber,
                deductedKg: share.deductedKg.toString(),
                receivedKg: share.receivedKg.toString(),
              }),
        )
      })

      const [firstDo] = row.dos

      const qualityRows = new Map(
        row.dos.flatMap((line) => line.qualities).map((quality) => [quality.code, quality]),
      )

      for (const quality of data.qualities) {
        if (!qualityRows.has(quality.code))
          fail(
            'qualities',
            t('common.qc_is_not', {
              code: quality.code,
              doNumber: firstDo?.doNumber,
            }),
          )
      }

      if (Object.keys(errors).length) throw new ValidationError(errors)

      if (overKg.greaterThan(ZERO) && kioskLane)
        await holdOverDo(
          row,
          data,
          {
            weighbridge,
            operatorId,
            kioskLane,
            manualReason,
          },
          second,
          net,
          allowedKg,
          limits,
        )

      if (overKg.greaterThan(ZERO)) {
        await journeyService.record({
          registrationId: row.id,
          event: 'WEIGHING_REFUSED',
          source: 'CONSOLE',
          doneBy: operatorId,
          weighbridge,
          weightKg: second,
          message: t('weighbridge.over_do_net_kg_kg', {
            net: net.toString(),
            allowedKg: allowedKg.toString(),
          }),
          detail: {
            reason: 'OVER_DO',
            netKg: net.toString(),
            allowedKg: allowedKg.toString(),
          },
        })

        throw new ValidationError({
          weightKg: [
            t('weighbridge.net_kg_is_more_than', {
              net: net.toString(),
              allowedKg: allowedKg.toString(),
              limits: doList(limits),
            }),
          ],
        })
      }

      const nextStage = await nextStageOrFail(row)
      const now = weighedNow()
      const cctv = await cctvAt(row, 'SECOND', now.weighedAt)
      const stageCode = cctv.held ? 'wb_out' : nextStage

      const saved = await repository
        .saveSecond({
          registrationId: row.id,
          nextStage: stageCode,
          header: header(data),
          ...now,
          weighbridge,
          weightKg: second,
          operatorId,
          isManual: !kioskLane,
          manualReason,
          qualities: data.qualities.map((quality) => ({
            id: qualityRows.get(quality.code)?.id ?? '',
            factoryValue: quality.factoryValue,
          })),
          grossKg: gross,
          tareKg: tare,
          deductionKg,
          netKg: net,
          doShares: limits.map((limit, index) => ({
            id: limit.id,
            receivedKg: shares[index]?.receivedKg ?? ZERO,
            deductedKg: shares[index]?.deductedKg ?? ZERO,
            netKg: shares[index]?.netKg ?? ZERO,
          })),
        })
        .catch((error: unknown) => stillThere(error, row))

      await journeyService.record({
        registrationId: row.id,
        event: 'WEIGHED_OUT',
        source: kioskLane ? 'KIOSK' : 'CONSOLE',
        fromStageCode: 'wb_out',
        doneBy: operatorId,
        weighbridge,
        weightKg: second,
        message: cctv.message,
        detail: {
          weighingNumber: saved.number,
          grossKg: gross.toString(),
          tareKg: tare.toString(),
          deductionKg: deductionKg.toString(),
          netKg: net.toString(),
          doNets: limits.map((limit, index) => ({
            doNumber: limit.doNumber,
            receivedKg: (shares[index]?.receivedKg ?? ZERO).toString(),
            deductedKg: (shares[index]?.deductedKg ?? ZERO).toString(),
            netKg: (shares[index]?.netKg ?? ZERO).toString(),
          })),
          manualReason,
          cctvHeld: cctv.held,
        },
      })

      return {
        registrationId: row.id,
        registrationNumber: row.number,
        weighingNumber: saved.number,
        step: 'SECOND',
        netKg: net.toString(),
        isOverTare: weighing.isOverTare,
        stageCode,
        cctvMessage: cctv.message,
      }
    })
  },
}
