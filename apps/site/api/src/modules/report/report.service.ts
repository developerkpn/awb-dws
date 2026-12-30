import type {
  DriverBlacklistLocationOption,
  DriverBlacklistReportFilter,
  DriverBlacklistReportGroup,
  DriverBlacklistReportResult,
  GoodsReportFilter,
  GoodsReportResult,
  GoodsReportRow,
  GoodsSortOption,
  La1ReportFilter,
  La1ReportResult,
  La1ReportRow,
  OutstandingDoLookupFilter,
  OutstandingDoLookupItem,
  OutstandingDoReportFilter,
  OutstandingDoReportResult,
  OutstandingDoReportRow,
  QcReportFilter,
  QcReportGroup,
  QcReportQualityCell,
  QcReportQualityColumn,
  QcReportResult,
  QcReportRow,
  ReportPlantHeader,
  ReportPlateRegion,
  ReportTransactionDirection,
  WeighingListReportFilter,
  WeighingListReportResult,
} from '@awb/contracts'
import { env } from '../../config/env'
import type {
  FlattenedWeighingLine,
  Kg,
  ReportRegistrationRow,
  ReportWeighingRow,
  SenderNets,
  TransactionMeta,
} from '../../types/report'
import { reportDayOf, reportDayStartsAt } from '../../lib/plant-time'
import repository, { Decimal, netOfDo } from './report.repository'

const ZERO = new Decimal(0)

/** Directions of the WB.NET transaction types, for when the SAP master has no row for a code. */
const INBOUND_CODES = new Set([
  'BEL',
  'LGM',
  'LSI',
  'LSM',
  'LTM',
  'RTJ',
  'RVS',
  'TBM',
  'TOM',
  'TPI',
])

const OUTBOUND_CODES = new Set(['JUL', 'LGK', 'LSK', 'LSO', 'LTK', 'RTB', 'TBK', 'TOK', 'TPO'])

const SITE_TIMEZONE = 'Asia/Jakarta'

const siteDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SITE_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const siteTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: SITE_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const dateOnly = (value: Date) => value.toISOString().slice(0, 10)
const siteDateOnly = (value: Date) => siteDateFormatter.format(value)
const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null)
const kg = (value: Kg | null | undefined) => value?.toString() ?? null
const toUtcDate = (value: string) => new Date(`${value}T00:00:00.000Z`)

function nextDay(value: string) {
  const date = toUtcDate(value)

  date.setUTCDate(date.getUTCDate() + 1)

  return dateOnly(date)
}

const nextUtcDay = (value: string) => toUtcDate(nextDay(value))

function plantHeader(generatedBy: string): ReportPlantHeader {
  return {
    companyCode: env.SITE_COMPANY_CODE,
    companyName: env.SITE_COMPANY_NAME,
    locationCode: env.SITE_LOCATION_CODE,
    locationName: env.SITE_LOCATION_NAME,
    address: env.SITE_COMPANY_ADDRESS.split('|')
      .map((line) => line.trim())
      .filter(Boolean)
      .join(' - '),
    generatedAt: new Date().toISOString(),
    generatedBy,
  }
}

/** West Kalimantan plates start with KB, as in the WB.NET "KB / Non KB" filter. */
const isKalbarPlate = (plateNumber: string) => /^KB(?:[\s-]|\d|$)/i.test(plateNumber.trim())

function matchesPlate(plateNumber: string, region: ReportPlateRegion) {
  if (region === 'ALL') return true

  return region === 'KALBAR' ? isKalbarPlate(plateNumber) : !isKalbarPlate(plateNumber)
}

function directionOf(code: string, types: Map<string, TransactionMeta>) {
  const known = types.get(code)?.direction

  if (known) return known

  if (INBOUND_CODES.has(code)) return 'I'

  return OUTBOUND_CODES.has(code) ? 'O' : null
}

function matchesDirection(direction: 'I' | 'O' | null, wanted: ReportTransactionDirection) {
  if (wanted === 'ALL') return true

  return direction === (wanted === 'INBOUND' ? 'I' : 'O')
}

/** WB.NET numbers the parts of a split reference EUK1000001, EUK1000001AA, EUK1000001AB. */
const splitSuffix = (index: number) => (index === 0 ? '' : `A${String.fromCharCode(64 + index)}`)

const percentDiff = (diff: Kg | null, baseline: Kg | null) =>
  diff && baseline && !baseline.isZero() ? diff.times(100).dividedBy(baseline).toFixed(2) : null

function formatDurationHms(first: Date, second: Date | null): string | null {
  if (!second) return null

  const totalSeconds = Math.max(0, Math.floor((second.getTime() - first.getTime()) / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':')
}

function localTimeHm(isoString: string): string {
  return siteTimeFormatter.format(new Date(isoString))
}

function parseNumber(value: string | null | undefined): number | null {
  if (!value) return null

  const num = Number(value.trim().replace(',', '.'))

  return Number.isFinite(num) ? num : null
}

/** QC items whose SAP specification is a minimum (lower = outspec); every other item is a maximum. */
const MINIMUM_SPEC_CODES = new Set(['DOBI'])

/**
 * SAP sends plain numbers (FFA 5.000, DOBI 2). A spec of 0 means the DO has no spec, not a limit of 0.
 * For minimum-spec items like DOBI, a recorded 0 / 0.000 means empty / not measured, not outspec.
 * Operators and ranges are still read in case a spec ever carries them.
 */
export function isQualityOutspec(
  code: string,
  spec: string | null,
  factoryValue: string | null,
  estateValue: string | null,
): boolean {
  if (!spec?.trim()) return false

  const isMinimum = MINIMUM_SPEC_CODES.has(code.trim().toUpperCase())

  const parseMeasurement = (raw: string | null) => {
    const parsed = parseNumber(raw)

    if (parsed === null) return null

    return isMinimum && parsed === 0 ? null : parsed
  }

  const measured = parseMeasurement(factoryValue) ?? parseMeasurement(estateValue)

  if (measured === null) return false

  const trimmed = spec.trim().replace(/%$/, '').trim()
  const opMatch = trimmed.match(/^(<=|=<|>=|=>|<|>)\s*(-?\d+(?:[.,]\d+)?)$/)

  if (opMatch && opMatch[1] && opMatch[2]) {
    const op = opMatch[1]
    const limit = Number(opMatch[2].replace(',', '.'))

    if (op === '<=' || op === '=<') return measured > limit

    if (op === '<') return measured >= limit

    if (op === '>=' || op === '=>') return measured < limit

    if (op === '>') return measured <= limit
  }

  const rangeMatch = trimmed.match(/^(-?\d+(?:[.,]\d+)?)\s*-\s*(-?\d+(?:[.,]\d+)?)$/)

  if (rangeMatch && rangeMatch[1] && rangeMatch[2]) {
    const min = Number(rangeMatch[1].replace(',', '.'))
    const max = Number(rangeMatch[2].replace(',', '.'))

    return measured < min || measured > max
  }

  const limit = parseNumber(trimmed)

  if (limit === null || limit === 0) return false

  return isMinimum ? measured < limit : measured > limit
}

/** Sender net minus mill net, only on receipts that carry an STO number; +30 = 30 kg less received. */
function lossKgOf(
  direction: 'I' | 'O' | null,
  isReturn: boolean,
  stoNumber: string | null,
  otherPartyNet: Kg | null,
  factoryNet: Kg | null,
): Kg {
  if (direction !== 'I' || isReturn || !stoNumber?.trim() || !otherPartyNet || !factoryNet) {
    return ZERO
  }

  return otherPartyNet.minus(factoryNet)
}

/**
 * The sender's net of one DO. With several DOs the ticket has one net, so the mill nets typed per DO
 * count as its split only when they add up to it.
 */
function senderNetOf(
  line: SenderNets,
  registration: { otherPartyNet: Kg | null; dos: SenderNets[] },
): Kg | null {
  if (line.otherPartyNet) return line.otherPartyNet

  const { otherPartyNet, dos } = registration

  if (dos.length === 1 || !otherPartyNet) return otherPartyNet

  const typed = dos.reduce((total, item) => total.plus(item.factoryNet ?? ZERO), ZERO)

  return typed.equals(otherPartyNet) ? line.factoryNet : null
}

/**
 * Gross and tare per DO as WB.NET splits a ticket: the first DO carries the truck's tare, the others
 * only their own share with tare 0, so the rows of a truck add up to its gross and tare.
 */
function splitWeights(index: number, shares: (Kg | null)[], gross: Kg | null, tare: Kg | null) {
  const share = shares[index]

  if (!gross || !tare || !share)
    return {
      gross: null,
      tare: null,
    }

  if (index > 0)
    return {
      gross: share,
      tare: ZERO,
    }

  return {
    gross: shares.slice(1).reduce<Kg>((rest, item) => rest.minus(item ?? ZERO), gross),
    tare,
  }
}

/** One row per DO, with the share of the truck's weights that belongs to that DO. */
function flattenRegistrationDos(
  registration: ReportRegistrationRow,
  weighing: ReportWeighingRow | null,
  types: Map<string, TransactionMeta>,
): FlattenedWeighingLine[] {
  const { dos } = registration
  const single = dos.length === 1

  const received = dos.map(
    (line) =>
      line.receivedKg ??
      (single && weighing?.grossKg && weighing.tareKg
        ? weighing.grossKg.minus(weighing.tareKg)
        : null),
  )

  const senderNets = dos.map((line) => senderNetOf(line, registration))

  const differentHour = weighing
    ? formatDurationHms(weighing.firstWeighedAt, weighing.secondWeighedAt)
    : null

  const baseNumber = weighing ? weighing.number : registration.number

  const reportDate = weighing
    ? dateOnly(weighing.reportDate)
    : reportDayOf(registration.registeredAt)

  const status: FlattenedWeighingLine['status'] = !weighing
    ? 'NOT_WEIGHED'
    : weighing.status === 'COMPLETED'
      ? 'COMPLETED'
      : 'OPEN'

  return dos.map((line, index) => {
    const code = line.transactionCode.trim().toUpperCase()

    const { gross, tare } = splitWeights(
      index,
      received,
      weighing?.grossKg ?? null,
      weighing?.tareKg ?? null,
    )

    const sender = splitWeights(
      index,
      senderNets,
      registration.otherPartyGross,
      registration.otherPartyTare,
    )

    const factoryNet = netOfDo(line.netKg, dos.length, weighing?.netKg)
    const otherPartyNet = senderNets[index] ?? null
    const diff = factoryNet && otherPartyNet ? factoryNet.minus(otherPartyNet) : null
    const deduction = line.deductedKg ?? (single ? (weighing?.deductionKg ?? null) : null)

    const estateQuality =
      line.qualities
        .filter((q) => q.estateValue !== null)
        .map((q) => `${q.code}:${q.estateValue?.toString()}`)
        .join(', ') || null

    const factoryQuality =
      line.qualities
        .filter((q) => q.factoryValue !== null)
        .map((q) => `${q.code}:${q.factoryValue?.toString()}`)
        .join(', ') || null

    const direction = directionOf(code, types)

    return {
      weighingId: weighing?.id ?? null,
      registrationId: registration.id,
      registrationNumber: registration.number,
      referenceNumber: `${baseNumber}${splitSuffix(index)}`,
      status,
      reportDate,
      transactionCode: code,
      transactionName: line.transactionName ?? types.get(code)?.name ?? null,
      direction,
      doNumber: line.doNumber,
      contractNumber: line.contractNumber,
      piNumber: line.piNumber,
      stoNumber: line.stoNumber,
      doStoNumber: line.doStoNumber,
      soItem: line.soItem,
      doSapNumber: line.doSapNumber,
      doSapItem: line.doSapItem,
      loadingQuantity: line.loadingQuantity,
      otherPartyReference: registration.otherPartyReference,
      additionalInfo: registration.additionalInfo,
      qStandard: line.qStandard,
      storageCode: line.storageCode,
      tank: line.storageCode || registration.destinationCode,
      conversionNet: line.conversionNet,
      conversionUnit: line.conversionUnit,
      gunnyCount: index === 0 ? registration.gunnyCount : null,
      copraCount: index === 0 ? registration.copraCount : null,
      materialStuffing: registration.materialStuffing,
      internalNumber: line.internalNumber,
      estateQuality,
      factoryQuality,
      qualityDeduction: deduction,
      registeredAt: iso(registration.registeredAt),
      checkedOutAt: iso(registration.checkedOutAt),
      commodityCode: line.commodityCode,
      commodityName: line.commodityName,
      relationCode: line.relationCode,
      relationName: line.relationName,
      estate: line.estate,
      transporterCode: registration.transporterCode ?? line.transporterCode,
      transporterName: registration.transporterName,
      licenseNumber: registration.licenseNumber,
      driverName: registration.driverName,
      plateNumber: registration.plateNumber,
      tankerNumber: registration.tankerNumber,
      deliveryNote: registration.deliveryNote,
      sealNumber: registration.sealNumber,
      vendorSentAt: iso(registration.otherPartyWeighedAt),
      firstWeighedAt: weighing ? weighing.firstWeighedAt.toISOString() : null,
      secondWeighedAt: iso(weighing?.secondWeighedAt),
      firstWeighbridge: weighing?.firstWeighbridge?.trim() || null,
      secondWeighbridge: weighing?.secondWeighbridge?.trim() || null,
      otherPartyGross: sender.gross,
      otherPartyTare: sender.tare,
      otherPartyNet,
      factoryGross: gross,
      factoryTare: tare,
      factoryReceived: received[index] ?? null,
      factoryDeduction: deduction,
      factoryNet,
      diff,
      diffPercent: percentDiff(diff, otherPartyNet),
      lossKg: lossKgOf(
        direction,
        types.get(code)?.isReturn ?? false,
        line.stoNumber,
        otherPartyNet,
        factoryNet,
      ),
      ticketRemark: registration.ticketRemark,
      reportRemark: registration.reportRemark,
      differentHour,
      createdByName: registration.createdBy.name,
      revisedByName: registration.revisedBy?.name ?? null,
    }
  })
}

function flatten(
  weighings: ReportWeighingRow[],
  unweighed: ReportRegistrationRow[],
  types: Map<string, TransactionMeta>,
) {
  const lines: FlattenedWeighingLine[] = []

  for (const weighing of weighings) {
    lines.push(...flattenRegistrationDos(weighing.registration, weighing, types))
  }

  for (const registration of unweighed) {
    lines.push(...flattenRegistrationDos(registration, null, types))
  }

  return lines
}

/** Start and end time cut the first and last calendar day of the period. */
function matchesTimes(
  line: FlattenedWeighingLine,
  filter: { from?: string; to?: string; timeFrom?: string; timeTo?: string },
) {
  const moment = line.firstWeighedAt ?? line.registeredAt

  if (!moment || (!filter.timeFrom && !filter.timeTo)) return true

  const day = siteDateOnly(new Date(moment))
  const time = localTimeHm(moment)

  if (day === filter.from && filter.timeFrom && time < filter.timeFrom) return false

  return !(day === filter.to && filter.timeTo && time > filter.timeTo)
}

function matchesFilter(line: FlattenedWeighingLine, filter: WeighingListReportFilter) {
  const reference = filter.referenceNumber?.toUpperCase()
  const commodity = filter.commodityCode?.toUpperCase()
  const relation = filter.relationCode?.toUpperCase()
  const estate = filter.estate?.toUpperCase()
  const doNumber = filter.doNumber?.toUpperCase()
  const contract = filter.contractNumber?.toUpperCase()
  const transporter = filter.transporterCode?.toUpperCase()
  const license = filter.licenseNumber?.toUpperCase()
  const plate = filter.plateNumber?.toUpperCase()
  const tanker = filter.tankerNumber?.toUpperCase()
  const search = filter.search?.toUpperCase()

  if (!matchesDirection(line.direction, filter.direction)) return false

  if (!matchesPlate(line.plateNumber, filter.plateRegion)) return false

  if (filter.useDateFilter && !matchesTimes(line, filter)) return false

  if (filter.tankerOnly && !line.tankerNumber?.trim()) return false

  if (filter.qStandardOnly) {
    const qVal = line.qStandard?.trim() ?? ''

    if (!qVal) return false

    if (filter.qStandard && !qVal.toUpperCase().includes(filter.qStandard.toUpperCase())) {
      return false
    }
  }

  if (filter.nonQStandardOnly && Boolean(line.qStandard?.trim())) return false

  if (filter.warehouseOnly && !line.storageCode?.trim()) return false

  if (reference && !line.referenceNumber.toUpperCase().includes(reference)) return false

  if (commodity && !(line.commodityCode?.toUpperCase().includes(commodity) ?? false)) return false

  if (relation && line.relationCode?.toUpperCase() !== relation) return false

  if (estate && !(line.estate?.toUpperCase().includes(estate) ?? false)) return false

  if (doNumber && !line.doNumber.toUpperCase().includes(doNumber)) return false

  if (contract && !(line.contractNumber?.toUpperCase().includes(contract) ?? false)) return false

  if (transporter && !(line.transporterCode?.toUpperCase().includes(transporter) ?? false))
    return false

  if (license && !(line.licenseNumber?.toUpperCase().includes(license) ?? false)) return false

  if (plate && !line.plateNumber.toUpperCase().includes(plate)) return false

  if (tanker && !(line.tankerNumber?.toUpperCase().includes(tanker) ?? false)) return false

  if (!search) return true

  return [
    line.referenceNumber,
    line.registrationNumber,
    line.plateNumber,
    line.driverName,
    line.licenseNumber,
    line.doNumber,
    line.contractNumber,
    line.relationCode,
    line.relationName,
    line.commodityCode,
    line.commodityName,
    line.transporterCode,
    line.transporterName,
  ]
    .join(' ')
    .toUpperCase()
    .includes(search)
}

/** Without a date filter only the newest weighings are read. */
const MAX_UNFILTERED_WEIGHINGS = 2000

function sum(lines: FlattenedWeighingLine[], pick: (line: FlattenedWeighingLine) => Kg | null) {
  return lines.reduce((total, line) => total.plus(pick(line) ?? ZERO), ZERO)
}

export default {
  qStandards(search?: string) {
    return repository.qStandardOptions(search)
  },

  async weighingList(
    filter: WeighingListReportFilter,
    generatedBy: string,
  ): Promise<WeighingListReportResult> {
    const useDate = filter.useDateFilter && Boolean(filter.from && filter.to)

    const dateQuery = {
      from: useDate && filter.from ? toUtcDate(filter.from) : undefined,
      to: useDate && filter.to ? toUtcDate(filter.to) : undefined,
      registeredFrom: useDate && filter.from ? reportDayStartsAt(filter.from) : undefined,
      registeredBefore: useDate && filter.to ? reportDayStartsAt(nextDay(filter.to)) : undefined,
      includeOpen: filter.includeOpen,
      take: useDate ? undefined : MAX_UNFILTERED_WEIGHINGS + 1,
    }

    const [rawWeighings, rawUnweighed, types] = await Promise.all([
      repository.findWeighings(dateQuery),
      filter.includeNotWeighed
        ? repository.findRegistrationsWithoutWeighing(dateQuery)
        : Promise.resolve([]),
      repository.transactionTypes(),
    ])

    const truncated =
      !useDate &&
      (rawWeighings.length > MAX_UNFILTERED_WEIGHINGS ||
        rawUnweighed.length > MAX_UNFILTERED_WEIGHINGS)

    const weighings = useDate ? rawWeighings : rawWeighings.slice(-MAX_UNFILTERED_WEIGHINGS)
    const unweighed = useDate ? rawUnweighed : rawUnweighed.slice(-MAX_UNFILTERED_WEIGHINGS)

    const lines = flatten(weighings, unweighed, types).filter((line) => matchesFilter(line, filter))
    const pageSize = filter.pageSize ?? 100
    const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(lines.length / pageSize))
    const page = Math.min(filter.page ?? 1, totalPages)
    const pagedLines = pageSize === 0 ? lines : lines.slice((page - 1) * pageSize, page * pageSize)

    const parties = await repository.contractParties([
      ...new Set(pagedLines.map((line) => line.doNumber.trim()).filter(Boolean)),
    ])

    const poOf = (doNumber: string) => parties.get(doNumber.trim().toUpperCase())?.poNumber ?? null

    const diff = sum(lines, (line) => line.diff)
    const otherPartyNet = sum(lines, (line) => line.otherPartyNet)

    return {
      plant: plantHeader(generatedBy),
      from: useDate ? (filter.from ?? null) : null,
      to: useDate ? (filter.to ?? null) : null,
      page,
      pageSize,
      truncated,
      rows: pagedLines.map((line) => ({
        weighingId: line.weighingId,
        registrationId: line.registrationId,
        registrationNumber: line.registrationNumber,
        referenceNumber: line.referenceNumber,
        status: line.status,
        reportDate: line.reportDate,
        transactionCode: line.transactionCode,
        transactionName: line.transactionName,
        direction: line.direction,
        doNumber: line.doNumber,
        contractNumber: line.contractNumber,
        piNumber: line.piNumber,
        stoNumber: line.stoNumber,
        poNumber: poOf(line.doNumber),
        doStoNumber: line.doStoNumber,
        soItem: line.soItem,
        doSapNumber: line.doSapNumber,
        firstWeighbridge: line.firstWeighbridge,
        secondWeighbridge: line.secondWeighbridge,
        loadingQuantityKg: kg(line.loadingQuantity),
        otherPartyReference: line.otherPartyReference,
        additionalInfo: line.additionalInfo,
        qStandard: line.qStandard,
        storageCode: line.storageCode,
        conversionNetKg: kg(line.conversionNet),
        conversionUnit: line.conversionUnit,
        gunnyCount: kg(line.gunnyCount),
        copraCount: kg(line.copraCount),
        materialStuffingKg: kg(line.materialStuffing),
        internalNumber: line.internalNumber,
        commodityCode: line.commodityCode,
        commodityName: line.commodityName,
        relationCode: line.relationCode,
        relationName: line.relationName,
        estate: line.estate,
        transporterCode: line.transporterCode,
        transporterName: line.transporterName,
        licenseNumber: line.licenseNumber,
        driverName: line.driverName,
        plateNumber: line.plateNumber,
        tankerNumber: line.tankerNumber,
        deliveryNote: line.deliveryNote,
        sealNumber: line.sealNumber,
        vendorSentAt: line.vendorSentAt,
        firstWeighedAt: line.firstWeighedAt,
        secondWeighedAt: line.secondWeighedAt,
        otherPartyGrossKg: kg(line.otherPartyGross),
        otherPartyTareKg: kg(line.otherPartyTare),
        otherPartyNetKg: kg(line.otherPartyNet),
        factoryGrossKg: kg(line.factoryGross),
        factoryTareKg: kg(line.factoryTare),
        factoryReceivedKg: kg(line.factoryReceived),
        factoryDeductionKg: kg(line.factoryDeduction),
        factoryNetKg: kg(line.factoryNet),
        diffKg: kg(line.diff),
        diffPercent: line.diffPercent,
        lossKg: line.lossKg.toString(),
        ticketRemark: line.ticketRemark,
        reportRemark: line.reportRemark,
        differentHour: line.differentHour,
        createdByName: line.createdByName,
        revisedByName: line.revisedByName,
      })),
      totals: {
        rowCount: lines.length,
        otherPartyGrossKg: sum(lines, (line) => line.otherPartyGross).toString(),
        otherPartyTareKg: sum(lines, (line) => line.otherPartyTare).toString(),
        otherPartyNetKg: otherPartyNet.toString(),
        factoryGrossKg: sum(lines, (line) => line.factoryGross).toString(),
        factoryTareKg: sum(lines, (line) => line.factoryTare).toString(),
        factoryReceivedKg: sum(lines, (line) => line.factoryReceived).toString(),
        factoryDeductionKg: sum(lines, (line) => line.factoryDeduction).toString(),
        factoryNetKg: sum(lines, (line) => line.factoryNet).toString(),
        diffKg: diff.toString(),
        diffPercent: percentDiff(diff, otherPartyNet),
        lossKg: sum(lines, (line) => line.lossKg).toString(),
      },
    }
  },

  /** U/ Today is a running total over the rows of the period, in report order (date, then time in). */
  async la1(filter: La1ReportFilter, generatedBy: string): Promise<La1ReportResult> {
    const commodity = filter.commodityCode.toUpperCase()
    const relation = filter.relationCode.toUpperCase()

    const [weighings, types] = await Promise.all([
      repository.findWeighings({
        from: toUtcDate(filter.from),
        to: toUtcDate(filter.to),
        includeOpen: false,
      }),
      repository.transactionTypes(),
    ])

    const matching = flatten(weighings, [], types).filter(
      (line) =>
        matchesDirection(line.direction, filter.direction) &&
        line.commodityCode?.toUpperCase() === commodity &&
        line.relationCode?.toUpperCase() === relation,
    )

    let runningNet = ZERO
    let runningReceived = ZERO
    let grossTotal = ZERO
    let tareTotal = ZERO
    let deductionTotal = ZERO

    const rows: La1ReportRow[] = matching.map((line) => {
      runningNet = runningNet.plus(line.factoryNet ?? ZERO)
      runningReceived = runningReceived.plus(line.factoryReceived ?? ZERO)
      grossTotal = grossTotal.plus(line.factoryGross ?? ZERO)
      tareTotal = tareTotal.plus(line.factoryTare ?? ZERO)
      deductionTotal = deductionTotal.plus(line.factoryDeduction ?? ZERO)

      return {
        weighingId: line.weighingId ?? line.registrationId,
        referenceNumber: line.referenceNumber,
        reportDate: line.reportDate,
        plateNumber: line.plateNumber,
        transporterName: line.transporterName,
        firstWeighedAt: line.firstWeighedAt ?? line.reportDate,
        secondWeighedAt: line.secondWeighedAt,
        doNumber: line.doNumber,
        grossKg: kg(line.factoryGross),
        tareKg: kg(line.factoryTare),
        receivedKg: kg(line.factoryReceived),
        deductionKg: kg(line.factoryDeduction),
        netKg: kg(line.factoryNet),
        netUpToDateKg: runningNet.toString(),
        receivedUpToDateKg: runningReceived.toString(),
      }
    })

    const firstMatch = matching[0]

    return {
      plant: plantHeader(generatedBy),
      from: filter.from,
      to: filter.to,
      commodityCode: filter.commodityCode,
      commodityName: firstMatch?.commodityName ?? null,
      relationCode: filter.relationCode,
      relationName: firstMatch?.relationName ?? null,
      rows,
      totals: {
        rowCount: rows.length,
        grossKg: grossTotal.toString(),
        tareKg: tareTotal.toString(),
        receivedKg: runningReceived.toString(),
        deductionKg: deductionTotal.toString(),
        netKg: runningNet.toString(),
        netUpToDateKg: runningNet.toString(),
        receivedUpToDateKg: runningReceived.toString(),
      },
    }
  },

  async goods(filter: GoodsReportFilter, generatedBy: string): Promise<GoodsReportResult> {
    const fromUtc = toUtcDate(filter.from)
    const toUtc = toUtcDate(filter.to)

    const [weighings, types] = await Promise.all([
      repository.findWeighings({
        from: fromUtc,
        to: toUtc,
        includeOpen: filter.includeOpen,
      }),
      repository.transactionTypes(),
    ])

    const txCode = filter.transactionCode?.toUpperCase()
    const refNo = filter.referenceNumber?.toUpperCase()
    const transporter = filter.transporterCode?.toUpperCase()
    const commodity = filter.commodityCode?.toUpperCase()
    const doNo = filter.doNumber?.toUpperCase()
    const tank = filter.tankCode?.toUpperCase()

    const filtered = flatten(weighings, [], types).filter((line) => {
      if (!matchesDirection(line.direction, filter.direction)) return false

      if (!matchesPlate(line.plateNumber, filter.plateRegion)) return false

      if (!matchesTimes(line, filter)) return false

      if (txCode && line.transactionCode.toUpperCase() !== txCode) return false

      if (refNo && !line.referenceNumber.toUpperCase().includes(refNo)) return false

      if (transporter && line.transporterCode?.toUpperCase() !== transporter) return false

      if (commodity && line.commodityCode?.toUpperCase() !== commodity) return false

      if (doNo && !line.doNumber.toUpperCase().includes(doNo)) return false

      if (tank && !(line.tank?.toUpperCase().includes(tank) ?? false)) return false

      if (filter.qStandardOnly) {
        const qVal = line.qStandard?.trim() ?? ''

        if (!qVal) return false

        if (filter.qStandard && !qVal.toUpperCase().includes(filter.qStandard.toUpperCase())) {
          return false
        }
      }

      if (filter.nonQStandardOnly && Boolean(line.qStandard?.trim())) return false

      return true
    })

    const uniqueDos = [...new Set(filtered.map((line) => line.doNumber.trim()).filter(Boolean))]

    const uniquePlates = [
      ...new Set(filtered.map((line) => line.plateNumber.trim()).filter(Boolean)),
    ]

    const [parties, priorNets, upToDateNets, yellowPlates] = await Promise.all([
      repository.contractParties(uniqueDos),
      repository.completedNetByDo(uniqueDos, { lt: fromUtc }),
      repository.completedNetByDo(uniqueDos, { lte: toUtc }),
      repository.yellowPlateSet(uniquePlates),
    ])

    const partyOf = (doNumber: string) =>
      parties.get(doNumber.trim().toUpperCase())?.quantityKg ?? null

    const poOf = (doNumber: string) => {
      const party = parties.get(doNumber.trim().toUpperCase())

      return party?.poNumber ?? party?.soNumber ?? null
    }

    const wbCodeOf = (first: string | null, second: string | null) => {
      if (first && second) return first === second ? first : `${first} / ${second}`

      return first ?? second ?? null
    }

    const priorNetOf = (doNumber: string) => priorNets.get(doNumber.trim().toUpperCase()) ?? ZERO

    const remainingOf = (doNumber: string) => {
      const party = partyOf(doNumber)

      if (!party) return null

      return party.minus(upToDateNets.get(doNumber.trim().toUpperCase()) ?? ZERO)
    }

    const withParty = filtered.filter((line) => {
      if (filter.minRemainingParty === undefined) return true

      const rem = remainingOf(line.doNumber)

      return rem !== null && rem.gte(filter.minRemainingParty)
    })

    const sortValue = (line: (typeof withParty)[number], by: GoodsSortOption) => {
      switch (by) {
        case 'CONTRACT':
          return line.contractNumber ?? ''
        case 'RELATION':
          return line.relationCode ?? ''
        case 'ESTATE':
          return line.estate ?? ''
        case 'TANK':
          return line.tank ?? ''
        case 'PO_NUMBER':
          return poOf(line.doNumber) ?? line.stoNumber ?? line.doNumber
        case 'COMMODITY':
          return line.commodityCode ?? ''
        case 'DO_NUMBER':
        default:
          return `${line.commodityCode ?? ''}|${line.relationCode ?? ''}|${line.doNumber}`
      }
    }

    const sorted = [...withParty].sort((a, b) => {
      const primary = sortValue(a, filter.sortBy).localeCompare(sortValue(b, filter.sortBy))

      if (primary !== 0) return primary

      const byGroup =
        `${a.commodityCode ?? ''}|${a.relationCode ?? ''}|${a.doNumber}`.localeCompare(
          `${b.commodityCode ?? ''}|${b.relationCode ?? ''}|${b.doNumber}`,
        )

      if (byGroup !== 0) return byGroup

      return (a.firstWeighedAt ?? '').localeCompare(b.firstWeighedAt ?? '')
    })

    const returnInfo = (line: (typeof sorted)[number]) => {
      const isReturn = types.get(line.transactionCode.trim().toUpperCase())?.isReturn ?? false
      const returnKgVal = isReturn ? line.factoryNet : null

      const returnPackVal =
        isReturn && (line.gunnyCount || line.copraCount)
          ? (line.gunnyCount ?? ZERO).plus(line.copraCount ?? ZERO)
          : null

      const lossKgVal = line.lossKg

      return {
        returnKgVal,
        returnPackVal,
        lossKgVal,
      }
    }

    let rows: GoodsReportRow[]

    if (filter.reportType === 'DAILY') {
      const runningSubByDo = new Map<string, Kg>()

      rows = sorted.map((line, index) => {
        const doKey = line.doNumber.trim().toUpperCase()
        const prior = priorNetOf(line.doNumber)
        const prevSub = runningSubByDo.get(doKey) ?? ZERO
        const sub = prevSub.plus(line.factoryNet ?? ZERO)

        runningSubByDo.set(doKey, sub)

        const uToday = prior.plus(sub)
        const party = partyOf(line.doNumber)
        const outstanding = party ? party.minus(uToday) : null
        const { returnKgVal, returnPackVal, lossKgVal } = returnInfo(line)

        return {
          key: `${line.referenceNumber}-${index}`,
          reportDate: line.reportDate,
          referenceNumber: line.referenceNumber,
          transactionCode: line.transactionCode,
          direction: line.direction,
          doNumber: line.doNumber,
          contractNumber: line.contractNumber,
          partyKg: kg(party),
          remainingPartyKg: kg(remainingOf(line.doNumber)),
          weightedInKg: prior.toString(),
          subTotalKg: sub.toString(),
          uTodayKg: uToday.toString(),
          outstandingKg: kg(outstanding),
          stoNumber: line.stoNumber,
          doStoNumber: line.doStoNumber,
          poNumber: poOf(line.doNumber),
          wbCode: wbCodeOf(line.firstWeighbridge, line.secondWeighbridge),
          returnKg: kg(returnKgVal),
          returnPack: kg(returnPackVal),
          lossKg: kg(lossKgVal),
          gunnyAsDeductionKg: kg(line.gunnyCount),
          firstWeighedAt: line.firstWeighedAt,
          secondWeighedAt: line.secondWeighedAt,
          differentHour: line.differentHour,
          sealNumber: line.sealNumber,
          transporterCode: line.transporterCode,
          transporterName: line.transporterName,
          relationCode: line.relationCode,
          relationName: line.relationName,
          estate: line.estate,
          qStandard: line.qStandard,
          otherPartyReference: line.otherPartyReference,
          otherPartyNetKg: kg(line.otherPartyNet),
          estateQuality: line.estateQuality,
          factoryQuality: line.factoryQuality,
          vendorSentAt: line.vendorSentAt,
          registeredAt: line.registeredAt,
          checkedOutAt: line.checkedOutAt,
          deductionKg: kg(line.factoryDeduction),
          qualityDeductionKg: kg(line.qualityDeduction),
          createdByName: line.createdByName,
          changedByName: line.revisedByName,
          plateNumber: line.plateNumber,
          yellowPlate: yellowPlates.has(line.plateNumber.trim().toUpperCase()),
          factoryGrossKg: kg(line.factoryGross),
          factoryTareKg: kg(line.factoryTare),
          factoryNetKg: kg(line.factoryNet),
          diffKg: kg(line.diff),
          tank: line.tank,
          commodityCode: line.commodityCode,
          commodityName: line.commodityName,
          doSapNumber: line.doSapNumber,
          doSapItem: line.doSapItem,
          internalNumber: line.internalNumber,
          licenseNumber: line.licenseNumber,
          driverName: line.driverName,
          ticketRemark: line.ticketRemark,
          reportRemark: line.reportRemark,
          additionalInfo: line.additionalInfo,
          loadingQuantityKg: kg(line.loadingQuantity),
          deliveryNote: line.deliveryNote,
          conversionNetKg: kg(line.conversionNet),
          conversionUnit: line.conversionUnit,
          piNumber: line.piNumber,
          materialStuffingKg: kg(line.materialStuffing),
          truckCount: 1,
        }
      })
    } else {
      const grouped = new Map<
        string,
        {
          sample: (typeof sorted)[number]
          periodKey: string
          weighingIds: Set<string>
          doNumbers: Set<string>
          relationCodes: Set<string>
          otherPartyNet: Kg
          gross: Kg
          tare: Kg
          deduction: Kg
          net: Kg
          diff: Kg
          loadingQty: Kg
          returnKg: Kg
          returnPack: Kg
          lossKg: Kg
          gunny: Kg
        }
      >()

      for (const line of sorted) {
        const periodKey =
          filter.reportType === 'CUMULATIVE_DAILY'
            ? line.reportDate
            : filter.reportType === 'CUMULATIVE_MONTHLY'
              ? line.reportDate.slice(0, 7)
              : line.doNumber

        const groupKey =
          filter.reportType === 'DO_DETAILS'
            ? line.doNumber
            : `${periodKey}|${line.commodityCode ?? ''}`

        const current = grouped.get(groupKey) ?? {
          sample: line,
          periodKey,
          weighingIds: new Set<string>(),
          doNumbers: new Set<string>(),
          relationCodes: new Set<string>(),
          otherPartyNet: ZERO,
          gross: ZERO,
          tare: ZERO,
          deduction: ZERO,
          net: ZERO,
          diff: ZERO,
          loadingQty: ZERO,
          returnKg: ZERO,
          returnPack: ZERO,
          lossKg: ZERO,
          gunny: ZERO,
        }

        const { returnKgVal, returnPackVal, lossKgVal } = returnInfo(line)

        current.weighingIds.add(line.weighingId ?? line.registrationId)

        if (line.doNumber) current.doNumbers.add(line.doNumber)

        if (line.relationCode) current.relationCodes.add(line.relationCode)

        current.otherPartyNet = current.otherPartyNet.plus(line.otherPartyNet ?? ZERO)
        current.gross = current.gross.plus(line.factoryGross ?? ZERO)
        current.tare = current.tare.plus(line.factoryTare ?? ZERO)
        current.deduction = current.deduction.plus(line.factoryDeduction ?? ZERO)
        current.net = current.net.plus(line.factoryNet ?? ZERO)
        current.diff = current.diff.plus(line.diff ?? ZERO)
        current.loadingQty = current.loadingQty.plus(line.loadingQuantity ?? ZERO)
        current.returnKg = current.returnKg.plus(returnKgVal ?? ZERO)
        current.returnPack = current.returnPack.plus(returnPackVal ?? ZERO)
        current.lossKg = current.lossKg.plus(lossKgVal ?? ZERO)
        current.gunny = current.gunny.plus(line.gunnyCount ?? ZERO)
        grouped.set(groupKey, current)
      }

      rows = [...grouped.entries()].map(([key, item]) => {
        const s = item.sample
        const singleDo = item.doNumbers.size === 1
        const singleRel = item.relationCodes.size === 1
        const party = singleDo ? partyOf(s.doNumber) : null
        const prior = singleDo ? priorNetOf(s.doNumber) : ZERO
        const uToday = prior.plus(item.net)
        const outstanding = party ? party.minus(uToday) : null

        return {
          key,
          reportDate: item.periodKey,
          referenceNumber: `${item.weighingIds.size} truk`,
          transactionCode: s.transactionCode,
          direction: s.direction,
          doNumber: singleDo ? s.doNumber : '',
          contractNumber: singleDo ? s.contractNumber : null,
          partyKg: kg(party),
          remainingPartyKg: singleDo ? kg(remainingOf(s.doNumber)) : null,
          weightedInKg: singleDo ? prior.toString() : null,
          subTotalKg: item.net.toString(),
          uTodayKg: singleDo ? uToday.toString() : null,
          outstandingKg: kg(outstanding),
          stoNumber: singleDo ? s.stoNumber : null,
          doStoNumber: singleDo ? s.doStoNumber : null,
          poNumber: singleDo ? poOf(s.doNumber) : null,
          wbCode: null,
          returnKg: item.returnKg.toString(),
          returnPack: item.returnPack.toString(),
          lossKg: item.lossKg.toString(),
          gunnyAsDeductionKg: item.gunny.toString(),
          firstWeighedAt: null,
          secondWeighedAt: null,
          differentHour: null,
          sealNumber: null,
          transporterCode: singleDo ? s.transporterCode : null,
          transporterName: singleDo ? s.transporterName : null,
          relationCode: singleRel ? s.relationCode : null,
          relationName: singleRel ? s.relationName : null,
          estate: singleRel ? s.estate : null,
          qStandard: singleDo ? s.qStandard : null,
          otherPartyReference: null,
          otherPartyNetKg: item.otherPartyNet.toString(),
          estateQuality: null,
          factoryQuality: null,
          vendorSentAt: null,
          registeredAt: null,
          checkedOutAt: null,
          deductionKg: item.deduction.toString(),
          qualityDeductionKg: null,
          createdByName: null,
          changedByName: null,
          plateNumber: `${item.weighingIds.size} truk`,
          yellowPlate: false,
          factoryGrossKg: item.gross.toString(),
          factoryTareKg: item.tare.toString(),
          factoryNetKg: item.net.toString(),
          diffKg: item.diff.toString(),
          tank: singleDo ? s.tank : null,
          commodityCode: s.commodityCode,
          commodityName: s.commodityName,
          doSapNumber: singleDo ? s.doSapNumber : null,
          doSapItem: singleDo ? s.doSapItem : null,
          internalNumber: singleDo ? s.internalNumber : null,
          licenseNumber: null,
          driverName: null,
          ticketRemark: null,
          reportRemark: null,
          additionalInfo: null,
          loadingQuantityKg: item.loadingQty.toString(),
          deliveryNote: null,
          conversionNetKg: null,
          conversionUnit: null,
          piNumber: singleDo ? s.piNumber : null,
          materialStuffingKg: null,
          truckCount: item.weighingIds.size,
        }
      })
    }

    const totalNum = (pick: (row: GoodsReportRow) => string | null) =>
      rows.reduce((acc, row) => acc.plus(pick(row) ? new Decimal(pick(row) as string) : ZERO), ZERO)

    return {
      plant: plantHeader(generatedBy),
      from: filter.from,
      to: filter.to,
      reportType: filter.reportType,
      rows,
      totals: {
        rowCount: rows.length,
        // A truck with several DOs has several rows but is one truck.
        truckCount: new Set(sorted.map((line) => line.registrationId)).size,
        otherPartyNetKg: totalNum((r) => r.otherPartyNetKg).toString(),
        factoryGrossKg: totalNum((r) => r.factoryGrossKg).toString(),
        factoryTareKg: totalNum((r) => r.factoryTareKg).toString(),
        deductionKg: totalNum((r) => r.deductionKg).toString(),
        factoryNetKg: totalNum((r) => r.factoryNetKg).toString(),
        diffKg: totalNum((r) => r.diffKg).toString(),
        returnKg: totalNum((r) => r.returnKg).toString(),
        returnPack: totalNum((r) => r.returnPack).toString(),
        lossKg: totalNum((r) => r.lossKg).toString(),
      },
    }
  },
  async outstandingDoLookup(filter: OutstandingDoLookupFilter): Promise<OutstandingDoLookupItem[]> {
    const [types, allContracts] = await Promise.all([
      repository.transactionTypes(),
      repository.findContractsForOutstandingLookup({
        showClosedDo: filter.showClosedDo,
        search: filter.search,
      }),
    ])

    const wantedDirection = filter.reportType === 'GOOD_RECEIVE' ? 'I' : 'O'

    const contracts = allContracts
      .filter((c) => directionOf(c.transactionCode.trim().toUpperCase(), types) === wantedDirection)
      .slice(0, filter.limit)

    const relationCodes = [
      ...new Set(contracts.map((c) => c.relationCode).filter((v): v is string => Boolean(v))),
    ]

    const { relations } = await repository.findRelationsAndCommodities(relationCodes, [])

    return contracts.map((c) => ({
      doNumber: c.doNumber,
      doDate: c.doDate ? dateOnly(c.doDate) : null,
      contractNumber: c.contractNumber,
      relationCode: c.relationCode,
      relationName: c.relationCode
        ? (relations.get(c.relationCode.trim().toUpperCase()) ?? null)
        : null,
      commodityCode: c.commodityCode,
      isClosed: c.isClosed,
    }))
  },
  async outstandingDo(
    filter: OutstandingDoReportFilter,
    generatedBy: string,
  ): Promise<OutstandingDoReportResult> {
    const types = await repository.transactionTypes()
    const wantedDirection = filter.reportType === 'GOOD_RECEIVE' ? 'I' : 'O'
    const allContracts = await repository.findContractsForOutstanding(filter)

    const contracts = allContracts
      .filter((c) => directionOf(c.transactionCode.trim().toUpperCase(), types) === wantedDirection)
      .slice(0, filter.maxRow)

    const doNumbers = [...new Set(contracts.map((c) => c.doNumber))]

    const relationCodes = [
      ...new Set(contracts.map((c) => c.relationCode).filter((v): v is string => Boolean(v))),
    ]

    const commodityCodes = [
      ...new Set(contracts.map((c) => c.commodityCode).filter((v): v is string => Boolean(v))),
    ]

    const [weighingDos, { relations, commodities }] = await Promise.all([
      repository.findWeighingsUpToDate(doNumbers, toUtcDate(filter.currentDate)),
      repository.findRelationsAndCommodities(relationCodes, commodityCodes),
    ])

    const monthStart = `${filter.currentDate.slice(0, 7)}-01`

    const aggMap = new Map<
      string,
      {
        netQty: Kg
        returnKg: Kg
        returnPack: Kg
        lossKg: Kg
        totalMtd: Kg
      }
    >()

    for (const item of weighingDos) {
      const key = item.doNumber.trim().toUpperCase()

      const current = aggMap.get(key) ?? {
        netQty: ZERO,
        returnKg: ZERO,
        returnPack: ZERO,
        lossKg: ZERO,
        totalMtd: ZERO,
      }

      const single = item.registration.dos.length === 1

      const net =
        netOfDo(item.netKg, item.registration.dos.length, item.registration.weighing?.netKg) ?? ZERO

      const otherPartyNet = senderNetOf(item, item.registration)
      const code = item.transactionCode.trim().toUpperCase()
      const meta = types.get(code)
      const isReturn = meta?.isReturn ?? false
      const dir = directionOf(code, types)

      if (isReturn) {
        current.returnKg = current.returnKg.plus(net)

        if (single) {
          const packs = (item.registration.gunnyCount ?? ZERO).plus(
            item.registration.copraCount ?? ZERO,
          )

          current.returnPack = current.returnPack.plus(packs)
        }
      } else if (dir === wantedDirection) {
        current.netQty = current.netQty.plus(net)

        const reportDateStr = item.registration.weighing
          ? dateOnly(item.registration.weighing.reportDate)
          : ''

        if (reportDateStr >= monthStart) {
          current.totalMtd = current.totalMtd.plus(net)
        }

        current.lossKg = current.lossKg.plus(
          lossKgOf(dir, isReturn, item.stoNumber, otherPartyNet, net),
        )
      }

      aggMap.set(key, current)
    }

    const rows: OutstandingDoReportRow[] = contracts.map((c) => {
      const key = c.doNumber.trim().toUpperCase()

      const agg = aggMap.get(key) ?? {
        netQty: ZERO,
        returnKg: ZERO,
        returnPack: ZERO,
        lossKg: ZERO,
        totalMtd: ZERO,
      }

      const party = c.quantityKg ?? ZERO
      const outstanding = party.minus(agg.netQty)

      const poNumber = c.poNumber ? (c.poItem ? `${c.poNumber}/${c.poItem}` : c.poNumber) : null
      const soNumber = c.soNumber ? (c.soItem ? `${c.soNumber}/${c.soItem}` : c.soNumber) : null
      const poSoNumber = poNumber ?? soNumber ?? c.stoNumber ?? null

      const relationName = c.relationCode
        ? (relations.get(c.relationCode.trim().toUpperCase()) ?? null)
        : null

      const commodityMeta = c.commodityCode
        ? commodities.get(c.commodityCode.trim().toUpperCase())
        : undefined

      return {
        doNumber: c.doNumber,
        doDate: c.doDate ? dateOnly(c.doDate) : null,
        contractNumber: c.contractNumber,
        poSoNumber,
        incoterm: c.incoterm,
        relationCode: c.relationCode,
        relationName,
        commodityCode: c.commodityCode,
        commodityName: commodityMeta?.name ?? null,
        baseUom: 'KG',
        partyKg: party.toString(),
        netQtyKg: agg.netQty.toString(),
        returnKg: agg.returnKg.toString(),
        returnPack: agg.returnPack.toString(),
        lossKg: agg.lossKg.toString(),
        totalMtdKg: agg.totalMtd.toString(),
        outstandingKg: outstanding.toString(),
        isClosed: c.isClosed,
      }
    })

    const sumCol = (pick: (row: OutstandingDoReportRow) => string) =>
      rows.reduce((acc, row) => acc.plus(new Decimal(pick(row))), ZERO).toString()

    return {
      plant: plantHeader(generatedBy),
      reportType: filter.reportType,
      doNumberFrom: filter.doNumberFrom,
      doNumberTo: filter.doNumberTo,
      currentDate: filter.currentDate,
      rows,
      totals: {
        rowCount: rows.length,
        partyKg: sumCol((r) => r.partyKg),
        netQtyKg: sumCol((r) => r.netQtyKg),
        returnKg: sumCol((r) => r.returnKg),
        returnPack: sumCol((r) => r.returnPack),
        lossKg: sumCol((r) => r.lossKg),
        totalMtdKg: sumCol((r) => r.totalMtdKg),
        outstandingKg: sumCol((r) => r.outstandingKg),
      },
    }
  },

  async qc(filter: QcReportFilter, generatedBy: string): Promise<QcReportResult> {
    const dateRange =
      filter.useDateFilter && filter.from && filter.to
        ? {
            from: toUtcDate(filter.from),
            to: toUtcDate(filter.to),
          }
        : null

    const [found, types] = await Promise.all([
      repository.findWeighings({
        ...(dateRange ?? { take: MAX_UNFILTERED_WEIGHINGS + 1 }),
        includeOpen: false,
      }),
      repository.transactionTypes(),
    ])

    const truncated = !dateRange && found.length > MAX_UNFILTERED_WEIGHINGS
    const weighings = truncated ? found.slice(-MAX_UNFILTERED_WEIGHINGS) : found

    const lines = weighings.flatMap((weighing) =>
      weighing.registration.dos.map((line, index) => ({
        weighing,
        line,
        // The lab tests the truck once and its values are kept on the first DO, so every DO shows them.
        qualities: line.qualities.length
          ? line.qualities
          : (weighing.registration.dos[0]?.qualities ?? []),
        referenceNumber: `${weighing.number}${splitSuffix(index)}`,
      })),
    )

    const commodityFilter = filter.commodityCode?.toUpperCase()
    const estateFilter = filter.estate?.toUpperCase()
    const relationFilter = filter.relationCode?.toUpperCase()
    const doFilter = filter.doNumber?.toUpperCase()

    const groupMap = new Map<
      string,
      {
        commodityCode: string
        commodityName: string | null
        columns: Map<string, QcReportQualityColumn>
        rows: QcReportRow[]
      }
    >()

    for (const { weighing, line, qualities: measured, referenceNumber } of lines) {
      const reg = weighing.registration

      if (!measured.length) continue

      const txCode = line.transactionCode.trim().toUpperCase()
      const direction = directionOf(txCode, types)

      if (!matchesDirection(direction, filter.direction)) continue

      if (commodityFilter && line.commodityCode?.trim().toUpperCase() !== commodityFilter) continue

      if (relationFilter && line.relationCode?.trim().toUpperCase() !== relationFilter) continue

      if (estateFilter && !(line.estate?.toUpperCase().includes(estateFilter) ?? false)) continue

      if (doFilter && !line.doNumber.trim().toUpperCase().includes(doFilter)) continue

      const qualities: Record<string, QcReportQualityCell> = {}
      let rowOutspec = false

      for (const q of measured) {
        const qCode = q.code.trim().toUpperCase()
        const outspec = isQualityOutspec(qCode, q.sapSpecification, q.factoryValue, q.estateValue)

        if (outspec) rowOutspec = true

        qualities[qCode] = {
          estateValue: q.estateValue,
          factoryValue: q.factoryValue,
          sapSpecification: q.sapSpecification,
          isOutspec: outspec,
        }
      }

      if (filter.outspecOnly && !rowOutspec) continue

      const commodityCode = line.commodityCode?.trim() || 'UNKNOWN'
      let group = groupMap.get(commodityCode)

      if (!group) {
        group = {
          commodityCode,
          commodityName: line.commodityName,
          columns: new Map(),
          rows: [],
        }

        groupMap.set(commodityCode, group)
      }

      for (const q of measured) {
        const qCode = q.code.trim().toUpperCase()

        if (!group.columns.has(qCode)) {
          group.columns.set(qCode, {
            code: qCode,
            name: q.name,
          })
        }
      }

      group.rows.push({
        referenceNumber,
        doNumber: line.doNumber,
        plateNumber: reg.plateNumber,
        estate: line.estate,
        relationCode: line.relationCode,
        relationName: line.relationName,
        reportDate: dateOnly(weighing.reportDate),
        isOutspec: rowOutspec,
        qualities,
      })
    }

    const groups: QcReportGroup[] = [...groupMap.values()]
      .sort((a, b) => a.commodityCode.localeCompare(b.commodityCode))
      .map((group) => ({
        commodityCode: group.commodityCode,
        commodityName: group.commodityName,
        qualityColumns: [...group.columns.values()],
        rows: group.rows.sort((a, b) => a.referenceNumber.localeCompare(b.referenceNumber)),
      }))

    const rowCount = groups.reduce((sum, g) => sum + g.rows.length, 0)

    return {
      plant: plantHeader(generatedBy),
      direction: filter.direction,
      useDateFilter: filter.useDateFilter,
      from: filter.useDateFilter ? (filter.from ?? null) : null,
      to: filter.useDateFilter ? (filter.to ?? null) : null,
      truncated,
      groups,
      rowCount,
    }
  },
  /** One driver master serves the whole plant (K1 and K2 share the same weighbridges and drivers). */
  driverBlacklistLocations(): Promise<DriverBlacklistLocationOption[]> {
    return Promise.resolve([
      {
        companyCode: env.SITE_COMPANY_CODE,
        companyName: env.SITE_COMPANY_NAME,
        locationCode: env.SITE_LOCATION_CODE,
        locationName: env.SITE_LOCATION_NAME,
      },
    ])
  },
  async driverBlacklist(
    filter: DriverBlacklistReportFilter,
    generatedBy: string,
  ): Promise<DriverBlacklistReportResult> {
    const drivers = await repository.blacklistedDrivers()

    const fromDate = filter.useDateFilter && filter.from ? toUtcDate(filter.from) : null
    const toDateEnd = filter.useDateFilter && filter.to ? nextUtcDay(filter.to) : null

    const companyCode = env.SITE_COMPANY_CODE
    const companyName = env.SITE_COMPANY_NAME
    const locationCode = env.SITE_LOCATION_CODE
    const locationName = env.SITE_LOCATION_NAME

    const requestedCompany = filter.selectAllLocation
      ? null
      : filter.companyCode?.trim().toUpperCase() || null

    const requestedLocation = filter.selectAllLocation
      ? null
      : filter.locationCode?.trim().toUpperCase() || null

    const matchesPlant =
      (!requestedCompany || requestedCompany === companyCode.toUpperCase()) &&
      (!requestedLocation || requestedLocation === locationCode.toUpperCase())

    const rows = matchesPlant
      ? drivers
          .filter((driver) => {
            const effectiveDate = driver.blacklistedAt ?? driver.updatedAt

            if (fromDate && effectiveDate < fromDate) return false

            if (toDateEnd && effectiveDate >= toDateEnd) return false

            return true
          })
          .map((driver) => {
            const effectiveDate = driver.blacklistedAt ?? driver.updatedAt

            return {
              licenseNumber: driver.licenseNumber,
              name: driver.name,
              address: driver.address,
              birthPlace: driver.birthPlace,
              birthDate: driver.birthDate ? iso(driver.birthDate) : null,
              blacklistReason: driver.blacklistReason,
              truckNumber: driver.truckNumber,
              blacklistedAt: effectiveDate.toISOString(),
            }
          })
      : []

    const groups: DriverBlacklistReportGroup[] = rows.length
      ? [
          {
            companyCode,
            companyName,
            locationCode,
            locationName,
            rows,
          },
        ]
      : []

    return {
      plant: plantHeader(generatedBy),
      selectAllLocation: filter.selectAllLocation,
      companyCode: requestedCompany ?? companyCode,
      companyName:
        !requestedCompany || requestedCompany === companyCode.toUpperCase() ? companyName : '',
      locationCode: requestedLocation ?? locationCode,
      locationName:
        !requestedLocation || requestedLocation === locationCode.toUpperCase() ? locationName : '',
      useDateFilter: filter.useDateFilter,
      from: filter.useDateFilter ? (filter.from ?? null) : null,
      to: filter.useDateFilter ? (filter.to ?? null) : null,
      groups,
      rowCount: rows.length,
    }
  },
}
