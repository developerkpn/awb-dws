import { t } from '@awb/i18n'
import { z } from 'zod'

export const reportTransactionDirections = ['ALL', 'INBOUND', 'OUTBOUND'] as const
export const reportTransactionDirection = z.enum(reportTransactionDirections)
export type ReportTransactionDirection = z.infer<typeof reportTransactionDirection>

export const reportPlateRegions = ['ALL', 'KALBAR', 'NON_KALBAR'] as const
export const reportPlateRegion = z.enum(reportPlateRegions)
export type ReportPlateRegion = z.infer<typeof reportPlateRegion>

/** True when `to` is on or after `from` and at most one calendar month ahead (inclusive). */
export function isWithinOneMonthRange(from: string, to: string): boolean {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)

  if (!fy || !fm || !fd || !ty || !tm || !td) return false

  const start = Date.UTC(fy, fm - 1, fd)
  const end = Date.UTC(ty, tm - 1, td)

  if (end < start) return false

  const nextYear = fm === 12 ? fy + 1 : fy
  const nextMonth = fm === 12 ? 1 : fm + 1
  const daysInNextMonth = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate()

  return end <= Date.UTC(nextYear, nextMonth - 1, Math.min(fd, daysInNextMonth))
}

const booleanParam = (defaultValue: boolean) =>
  z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((value) => value === true || value === 'true')
    .default(defaultValue)

const timeParam = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, {
    error: () => t('validation.enter_time_as_hh_mm'),
  })
  .optional()
  .or(z.literal('').transform(() => undefined))

/** Filters of the WB.NET "Daftar Penimbangan" report; the period is at most one month. */
export const weighingListReportQuery = z
  .object({
    useDateFilter: booleanParam(true),
    from: z.iso
      .date({
        error: () => t('validation.enter_the_start_date_yyyy'),
      })
      .optional(),
    to: z.iso
      .date({
        error: () => t('validation.enter_the_end_date_yyyy'),
      })
      .optional(),
    timeFrom: timeParam,
    timeTo: timeParam,
    direction: reportTransactionDirection.default('ALL'),
    plateRegion: reportPlateRegion.default('ALL'),
    referenceNumber: z.string().trim().max(30).optional(),
    commodityCode: z.string().trim().max(50).optional(),
    relationCode: z.string().trim().max(50).optional(),
    estate: z.string().trim().max(100).optional(),
    doNumber: z.string().trim().max(100).optional(),
    contractNumber: z.string().trim().max(50).optional(),
    transporterCode: z.string().trim().max(50).optional(),
    licenseNumber: z.string().trim().max(30).optional(),
    plateNumber: z.string().trim().max(20).optional(),
    tankerNumber: z.string().trim().max(30).optional(),
    tankerOnly: booleanParam(false),
    qStandardOnly: booleanParam(false),
    qStandard: z.string().trim().max(50).optional(),
    nonQStandardOnly: booleanParam(false),
    warehouseOnly: booleanParam(false),
    search: z.string().trim().max(100).optional(),
    includeOpen: booleanParam(false),
    includeNotWeighed: booleanParam(false),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(0).max(2000).default(100),
  })
  .superRefine((value, ctx) => {
    if (!value.useDateFilter) return

    if (!value.from) {
      ctx.addIssue({
        code: 'custom',
        path: ['from'],
        message: t('validation.enter_the_start_date_yyyy'),
      })
    }

    if (!value.to) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: t('validation.enter_the_end_date_yyyy'),
      })
    }

    if (!value.from || !value.to) return

    if (value.to < value.from) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: t('validation.end_date_must_be'),
      })
    } else if (!isWithinOneMonthRange(value.from, value.to)) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: t('validation.date_range_cannot_exceed_1'),
      })
    }
  })
export type WeighingListReportQuery = z.input<typeof weighingListReportQuery>
export type WeighingListReportFilter = z.output<typeof weighingListReportQuery>

function validateDateRange(
  value: { from?: string; to?: string },
  ctx: z.RefinementCtx,
  required = true,
) {
  if (!required && !value.from && !value.to) return

  if (!value.from) {
    ctx.addIssue({
      code: 'custom',
      path: ['from'],
      message: t('validation.enter_the_start_date_yyyy'),
    })
  }

  if (!value.to) {
    ctx.addIssue({
      code: 'custom',
      path: ['to'],
      message: t('validation.enter_the_end_date_yyyy'),
    })
  }

  if (!value.from || !value.to) return

  if (value.to < value.from) {
    ctx.addIssue({
      code: 'custom',
      path: ['to'],
      message: t('validation.end_date_must_be'),
    })
  } else if (!isWithinOneMonthRange(value.from, value.to)) {
    ctx.addIssue({
      code: 'custom',
      path: ['to'],
      message: t('validation.date_range_cannot_exceed_1'),
    })
  }
}

export const la1ReportQuery = z
  .object({
    from: z.iso.date({
      error: () => t('validation.enter_the_start_date_yyyy'),
    }),
    to: z.iso.date({
      error: () => t('validation.enter_the_end_date_yyyy'),
    }),
    direction: reportTransactionDirection.default('ALL'),
    commodityCode: z
      .string()
      .trim()
      .min(1, {
        error: () => t('validation.enter_commodity_code'),
      })
      .max(50),
    relationCode: z
      .string()
      .trim()
      .min(1, {
        error: () => t('validation.enter_supplier_code'),
      })
      .max(50),
  })
  .superRefine((value, ctx) => validateDateRange(value, ctx))
export type La1ReportQuery = z.input<typeof la1ReportQuery>
export type La1ReportFilter = z.output<typeof la1ReportQuery>

export const goodsReportTypes = [
  'DAILY',
  'CUMULATIVE_DAILY',
  'CUMULATIVE_MONTHLY',
  'DO_DETAILS',
] as const
export const goodsReportType = z.enum(goodsReportTypes)
export type GoodsReportType = z.infer<typeof goodsReportType>

export const goodsSortOptions = [
  'DO_NUMBER',
  'CONTRACT',
  'RELATION',
  'ESTATE',
  'TANK',
  'PO_NUMBER',
  'COMMODITY',
] as const
export const goodsSortOption = z.enum(goodsSortOptions)
export type GoodsSortOption = z.infer<typeof goodsSortOption>

export const goodsReportQuery = z
  .object({
    from: z.iso.date({
      error: () => t('validation.enter_the_start_date_yyyy'),
    }),
    to: z.iso.date({
      error: () => t('validation.enter_the_end_date_yyyy'),
    }),
    timeFrom: timeParam,
    timeTo: timeParam,
    direction: reportTransactionDirection.default('INBOUND'),
    plateRegion: reportPlateRegion.default('KALBAR'),
    reportType: goodsReportType.default('DAILY'),
    transactionCode: z.string().trim().max(20).optional(),
    referenceNumber: z.string().trim().max(30).optional(),
    transporterCode: z.string().trim().max(50).optional(),
    commodityCode: z.string().trim().max(50).optional(),
    doNumber: z.string().trim().max(100).optional(),
    tankCode: z.string().trim().max(50).optional(),
    qStandardOnly: booleanParam(false),
    qStandard: z.string().trim().max(50).optional(),
    nonQStandardOnly: booleanParam(false),
    sortBy: goodsSortOption.default('DO_NUMBER'),
    minRemainingParty: z.coerce.number().optional(),
    includeOpen: booleanParam(false),
  })
  .superRefine((value, ctx) => validateDateRange(value, ctx))
export type GoodsReportQuery = z.input<typeof goodsReportQuery>
export type GoodsReportFilter = z.output<typeof goodsReportQuery>

export interface ReportPlantHeader {
  companyCode: string
  companyName: string
  locationCode: string
  locationName: string
  address: string
  generatedAt: string
  generatedBy: string
}

/** One DO of one weighing. A truck with several DOs gives several rows, numbered like WB.NET splits. */
export interface WeighingListReportRow {
  weighingId: string | null
  registrationId: string
  registrationNumber: string
  referenceNumber: string
  status: 'NOT_WEIGHED' | 'OPEN' | 'COMPLETED'
  reportDate: string
  transactionCode: string
  transactionName: string | null
  direction: 'I' | 'O' | null
  doNumber: string
  contractNumber: string | null
  piNumber: string | null
  stoNumber: string | null
  poNumber: string | null
  doStoNumber: string | null
  soItem: string | null
  doSapNumber: string | null
  firstWeighbridge: string | null
  secondWeighbridge: string | null
  loadingQuantityKg: string | null
  otherPartyReference: string | null
  additionalInfo: string | null
  qStandard: string | null
  storageCode: string | null
  conversionNetKg: string | null
  conversionUnit: string | null
  gunnyCount: string | null
  copraCount: string | null
  materialStuffingKg: string | null
  internalNumber: string | null
  commodityCode: string | null
  commodityName: string | null
  relationCode: string | null
  relationName: string | null
  estate: string | null
  transporterCode: string | null
  transporterName: string | null
  licenseNumber: string | null
  driverName: string | null
  plateNumber: string
  tankerNumber: string | null
  deliveryNote: string | null
  sealNumber: string | null
  vendorSentAt: string | null
  firstWeighedAt: string | null
  secondWeighedAt: string | null
  otherPartyGrossKg: string | null
  otherPartyTareKg: string | null
  otherPartyNetKg: string | null
  factoryGrossKg: string | null
  factoryTareKg: string | null
  factoryReceivedKg: string | null
  factoryDeductionKg: string | null
  factoryNetKg: string | null
  diffKg: string | null
  diffPercent: string | null
  lossKg: string
  ticketRemark: string | null
  reportRemark: string | null
  differentHour: string | null
  createdByName: string | null
  revisedByName: string | null
}

export interface WeighingListReportTotals {
  rowCount: number
  otherPartyGrossKg: string
  otherPartyTareKg: string
  otherPartyNetKg: string
  factoryGrossKg: string
  factoryTareKg: string
  factoryReceivedKg: string
  factoryDeductionKg: string
  factoryNetKg: string
  diffKg: string
  diffPercent: string | null
  lossKg: string
}

export interface WeighingListReportResult {
  plant: ReportPlantHeader
  from: string | null
  to: string | null
  page: number
  pageSize: number
  truncated: boolean
  rows: WeighingListReportRow[]
  totals: WeighingListReportTotals
}

export interface La1ReportRow {
  weighingId: string
  referenceNumber: string
  reportDate: string
  plateNumber: string
  transporterName: string | null
  firstWeighedAt: string
  secondWeighedAt: string | null
  doNumber: string
  grossKg: string | null
  tareKg: string | null
  receivedKg: string | null
  deductionKg: string | null
  netKg: string | null
  netUpToDateKg: string
  receivedUpToDateKg: string
}

export interface La1ReportTotals {
  rowCount: number
  grossKg: string
  tareKg: string
  receivedKg: string
  deductionKg: string
  netKg: string
  netUpToDateKg: string
  receivedUpToDateKg: string
}

export interface La1ReportResult {
  plant: ReportPlantHeader
  from: string
  to: string
  commodityCode: string
  commodityName: string | null
  relationCode: string
  relationName: string | null
  rows: La1ReportRow[]
  totals: La1ReportTotals
}

export interface GoodsReportRow {
  key: string
  reportDate: string
  referenceNumber: string
  transactionCode: string
  direction: 'I' | 'O' | null
  doNumber: string
  contractNumber: string | null
  partyKg: string | null
  remainingPartyKg: string | null
  weightedInKg: string | null
  subTotalKg: string | null
  uTodayKg: string | null
  outstandingKg: string | null
  stoNumber: string | null
  doStoNumber: string | null
  poNumber: string | null
  wbCode: string | null
  returnKg: string | null
  returnPack: string | null
  lossKg: string | null
  gunnyAsDeductionKg: string | null
  firstWeighedAt: string | null
  secondWeighedAt: string | null
  differentHour: string | null
  sealNumber: string | null
  transporterCode: string | null
  transporterName: string | null
  relationCode: string | null
  relationName: string | null
  estate: string | null
  qStandard: string | null
  otherPartyReference: string | null
  otherPartyNetKg: string | null
  estateQuality: string | null
  factoryQuality: string | null
  vendorSentAt: string | null
  registeredAt: string | null
  checkedOutAt: string | null
  deductionKg: string | null
  qualityDeductionKg: string | null
  createdByName: string | null
  changedByName: string | null
  plateNumber: string
  yellowPlate: boolean
  factoryGrossKg: string | null
  factoryTareKg: string | null
  factoryNetKg: string | null
  diffKg: string | null
  tank: string | null
  commodityCode: string | null
  commodityName: string | null
  doSapNumber: string | null
  doSapItem: string | null
  internalNumber: string | null
  licenseNumber: string | null
  driverName: string | null
  ticketRemark: string | null
  reportRemark: string | null
  additionalInfo: string | null
  loadingQuantityKg: string | null
  deliveryNote: string | null
  conversionNetKg: string | null
  conversionUnit: string | null
  piNumber: string | null
  materialStuffingKg: string | null
  truckCount: number
}

export interface GoodsReportTotals {
  rowCount: number
  truckCount: number
  otherPartyNetKg: string
  factoryGrossKg: string
  factoryTareKg: string
  deductionKg: string
  factoryNetKg: string
  diffKg: string
  returnKg: string
  returnPack: string
  lossKg: string
}

export interface GoodsReportResult {
  plant: ReportPlantHeader
  from: string
  to: string
  reportType: GoodsReportType
  rows: GoodsReportRow[]
  totals: GoodsReportTotals
}

export const outstandingDoReportTypes = ['GOOD_RECEIVE', 'GOOD_ISSUE'] as const
export const outstandingDoReportType = z.enum(outstandingDoReportTypes)
export type OutstandingDoReportType = z.infer<typeof outstandingDoReportType>

export const outstandingDoReportQuery = z.object({
  reportType: outstandingDoReportType.default('GOOD_ISSUE'),
  showClosedDo: booleanParam(false),
  doNumberFrom: z
    .string()
    .trim()
    .min(1, {
      error: () => t('common.enter_the_first_do_number'),
    })
    .max(100),
  doNumberTo: z
    .string()
    .trim()
    .min(1, {
      error: () => t('common.enter_the_second_do_number'),
    })
    .max(100),
  currentDate: z.iso.date({
    error: () => t('validation.enter_current_date_yyyy_mm'),
  }),
  maxRow: z.coerce.number().int().min(1).max(5000).default(999),
})
export type OutstandingDoReportQuery = z.input<typeof outstandingDoReportQuery>
export type OutstandingDoReportFilter = z.output<typeof outstandingDoReportQuery>

export const outstandingDoLookupQuery = z.object({
  reportType: outstandingDoReportType.default('GOOD_ISSUE'),
  showClosedDo: booleanParam(false),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})
export type OutstandingDoLookupQuery = z.input<typeof outstandingDoLookupQuery>
export type OutstandingDoLookupFilter = z.output<typeof outstandingDoLookupQuery>

export interface OutstandingDoLookupItem {
  doNumber: string
  doDate: string | null
  contractNumber: string | null
  relationCode: string | null
  relationName: string | null
  commodityCode: string | null
  isClosed: boolean
}

export interface OutstandingDoReportRow {
  doNumber: string
  doDate: string | null
  contractNumber: string | null
  poSoNumber: string | null
  incoterm: string | null
  relationCode: string | null
  relationName: string | null
  commodityCode: string | null
  commodityName: string | null
  baseUom: string | null
  partyKg: string
  netQtyKg: string
  returnKg: string
  returnPack: string
  lossKg: string
  totalMtdKg: string
  outstandingKg: string
  isClosed: boolean
}

export interface OutstandingDoReportTotals {
  rowCount: number
  partyKg: string
  netQtyKg: string
  returnKg: string
  returnPack: string
  lossKg: string
  totalMtdKg: string
  outstandingKg: string
}

export interface OutstandingDoReportResult {
  plant: ReportPlantHeader
  reportType: OutstandingDoReportType
  doNumberFrom: string
  doNumberTo: string
  currentDate: string
  rows: OutstandingDoReportRow[]
  totals: OutstandingDoReportTotals
}

export const qcReportDirections = ['INBOUND', 'OUTBOUND'] as const
export const qcReportDirection = z.enum(qcReportDirections)
export type QcReportDirection = z.infer<typeof qcReportDirection>

/** Filters of the WB.NET "Daftar QC" report; the period is at most one month when enabled. */
export const qcReportQuery = z
  .object({
    direction: qcReportDirection.default('INBOUND'),
    useDateFilter: booleanParam(true),
    from: z.iso
      .date({
        error: () => t('validation.enter_the_start_date_yyyy'),
      })
      .optional(),
    to: z.iso
      .date({
        error: () => t('validation.enter_the_end_date_yyyy'),
      })
      .optional(),
    commodityCode: z.string().trim().max(50).optional(),
    estate: z.string().trim().max(100).optional(),
    relationCode: z.string().trim().max(50).optional(),
    doNumber: z.string().trim().max(100).optional(),
    outspecOnly: booleanParam(false),
  })
  .superRefine((value, ctx) => {
    if (!value.useDateFilter) return

    validateDateRange(value, ctx, true)
  })
export type QcReportQuery = z.input<typeof qcReportQuery>
export type QcReportFilter = z.output<typeof qcReportQuery>

export interface QcReportQualityColumn {
  code: string
  name: string | null
}

export interface QcReportQualityCell {
  estateValue: string | null
  factoryValue: string | null
  sapSpecification: string | null
  isOutspec: boolean
}

export interface QcReportRow {
  referenceNumber: string
  doNumber: string
  plateNumber: string
  estate: string | null
  relationCode: string | null
  relationName: string | null
  reportDate: string
  isOutspec: boolean
  qualities: Record<string, QcReportQualityCell>
}

export interface QcReportGroup {
  commodityCode: string
  commodityName: string | null
  qualityColumns: QcReportQualityColumn[]
  rows: QcReportRow[]
}

export interface QcReportResult {
  plant: ReportPlantHeader
  direction: QcReportDirection
  useDateFilter: boolean
  from: string | null
  to: string | null
  /** Without a date filter only the newest weighings are read; true when there were more. */
  truncated: boolean
  groups: QcReportGroup[]
  rowCount: number
}

/** Filters of the WB.NET "RepDriverBlacklist" report. */
export const driverBlacklistReportQuery = z
  .object({
    companyCode: z.string().trim().max(20).optional(),
    locationCode: z.string().trim().max(20).optional(),
    selectAllLocation: booleanParam(false),
    useDateFilter: booleanParam(true),
    from: z.iso
      .date({
        error: () => t('validation.enter_the_start_date_yyyy'),
      })
      .optional(),
    to: z.iso
      .date({
        error: () => t('validation.enter_the_end_date_yyyy'),
      })
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.useDateFilter) return

    if (!value.from && !value.to) return

    if (!value.from) {
      ctx.addIssue({
        code: 'custom',
        path: ['from'],
        message: t('validation.enter_the_start_date_yyyy'),
      })
    }

    if (!value.to) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: t('validation.enter_the_end_date_yyyy'),
      })
    }

    if (value.from && value.to && value.to < value.from) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: t('validation.end_date_must_be'),
      })
    }
  })
export type DriverBlacklistReportQuery = z.input<typeof driverBlacklistReportQuery>
export type DriverBlacklistReportFilter = z.output<typeof driverBlacklistReportQuery>

export interface DriverBlacklistLocationOption {
  companyCode: string
  companyName: string
  locationCode: string
  locationName: string
}

export interface DriverBlacklistReportRow {
  licenseNumber: string
  name: string
  address: string | null
  birthPlace: string | null
  birthDate: string | null
  blacklistReason: string | null
  truckNumber: string | null
  blacklistedAt: string
}

export interface DriverBlacklistReportGroup {
  companyCode: string
  companyName: string
  locationCode: string
  locationName: string
  rows: DriverBlacklistReportRow[]
}

export interface DriverBlacklistReportResult {
  plant: ReportPlantHeader
  selectAllLocation: boolean
  companyCode: string | null
  companyName: string | null
  locationCode: string | null
  locationName: string | null
  useDateFilter: boolean
  from: string | null
  to: string | null
  groups: DriverBlacklistReportGroup[]
  rowCount: number
}
