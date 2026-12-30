import { t } from '@awb/i18n'
import { z } from 'zod'
import { sortDirection } from '../common/sorting'
import type { WeighingType } from './registration'

/** WB.NET "Mulai Penimbangan", 2X: the first weight at stage wb_in, the second at wb_out. */
export const weighingSteps = ['FIRST', 'SECOND'] as const
export const weighingStep = z.enum(weighingSteps)
export type WeighingStep = z.infer<typeof weighingStep>

export const weighingStatuses = ['OPEN', 'COMPLETED', 'CANCELLED'] as const
export type WeighingStatus = (typeof weighingStatuses)[number]

export const weighingQueueSortFields = [
  'registeredAt',
  'plateNumber',
  'driverName',
  'firstWeighedAt',
] as const
export type WeighingQueueSortField = (typeof weighingQueueSortFields)[number]

/** Trucks waiting at the weighbridge, oldest first; no step means both. from/to filter the registration day. */
export const weighingQueueQuery = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    step: weighingStep.optional(),
    search: z.string().trim().max(100).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    sortBy: z.enum(weighingQueueSortFields).default('registeredAt'),
    sortDirection: sortDirection.default('asc'),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    error: () => t('validation.the_start_date_is_after'),
    path: ['to'],
  })
export type WeighingQueueQuery = z.input<typeof weighingQueueQuery>

export interface WeighingQueueItem {
  registrationId: string
  registrationNumber: string
  cardNumber: string | null
  queueTicketNumber: string | null
  plateNumber: string
  driverName: string | null
  transporterCode: string | null
  transporterName: string | null
  /** Net on the other party's own ticket, when the truck brought one. */
  otherPartyNet: string | null
  registeredAt: string
  step: WeighingStep
  weighingNumber: string | null
  firstWeightKg: string | null
  firstWeighedAt: string | null
  firstWeighbridge: string | null
  dos: {
    doNumber: string
    poNumber: string | null
    poItem: string | null
    transactionCode: string
    commodityCode: string | null
    commodityName: string | null
    relationName: string | null
  }[]
}

export interface WeighingQueueResult {
  items: WeighingQueueItem[]
  total: number
  /** Trucks per step with the same search and dates. */
  counts: Record<WeighingStep, number>
  /** This PC's weighbridge (by pc_ip), or null when the PC is not set up for one. */
  weighbridge: string | null
  /** The truck that tapped in on this PC's weighbridge and has not been weighed or released yet. */
  onScale: TruckOnScale | null
  pcIp: string
}

/** A weighbridge takes one truck at a time: from its tap-in until its weight is saved or it is released. */
export interface TruckOnScale {
  registrationId: string
  registrationNumber: string
  plateNumber: string
  /** The weighing the truck tapped in for; null at a weighbridge stage other than wb_in/wb_out. */
  step: WeighingStep | null
  tappedAt: string
  /** Set on an unmanned weighbridge: the lane phase (CCTV_HOLD waits for a manager); not released by hand. */
  lanePhase: string | null
}

/** A DO of the truck. Outstanding is the DO quantity less the net of other trucks already weighed out on it. */
export interface WeighingDoLine {
  lineNumber: number
  transactionCode: string
  transactionName: string | null
  doNumber: string
  poNumber: string | null
  poItem: string | null
  piNumber: string | null
  commodityCode: string | null
  commodityName: string | null
  contractNumber: string | null
  relationCode: string | null
  relationName: string | null
  transporterCode: string | null
  estate: string | null
  quantityKg: string | null
  outstandingKg: string | null
  loadingNoteNumber: string | null
  /** SAP plan of the loading note and the DO's over-delivery tolerance in %, read at registration. */
  loadingNotePlannedKg: string | null
  overDeliveryPercent: string | null
  /** The most net this DO takes at weigh out: plan plus tolerance, else what is left on the DO; null is no limit. */
  limitKg: string | null
  /** Once weighed out: this DO's share of gross less tare (filled in DO order), its deduction and net. */
  receivedKg: string | null
  deductedKg: string | null
  netKg: string | null
  otherPartyNet: string | null
  /** Fixed deduction in kg, from the registration. */
  deductionKg: string
  /** Percentage deduction; it applies to this DO's share of gross less tare at the second weight. */
  deductionPercent: string
}

export interface WeighingQualityLine {
  code: string
  name: string | null
  sapSpecification: string | null
  estateValue: string | null
  factoryValue: string | null
  isNetDeduction: boolean
}

export interface WeighingRecord {
  number: string
  status: WeighingStatus
  reportDate: string
  firstWeightKg: string
  firstWeighedAt: string
  firstWeighedBy: string
  secondWeightKg: string | null
  secondWeighedAt: string | null
  secondWeighedBy: string | null
  grossKg: string | null
  tareKg: string | null
  deductionKg: string | null
  netKg: string | null
  firstWeighbridge: string
  secondWeighbridge: string | null
  isOverTare: boolean
}

/** Everything the WB.NET weight-transaction form shows for one registration. */
export interface WeighingForm {
  registrationId: string
  registrationNumber: string
  hasDriverPhoto: boolean
  cardNumber: string | null
  registeredAt: string
  weighingType: WeighingType
  step: WeighingStep
  plateNumber: string
  licenseNumber: string | null
  driverName: string | null
  tankerNumber: string | null
  transporterCode: string | null
  transporterName: string | null
  deliveryNote: string | null
  isDifferentEstate: boolean
  ticketRemark: string | null
  reportRemark: string | null
  sealNumber: string | null
  additionalInfo: string | null
  otherParty: {
    reference: string | null
    weighedAt: string | null
    grossKg: string | null
    tareKg: string | null
    /** Null when the ticket has no deduction; netKg is already less it. */
    deductionKg: string | null
    netKg: string | null
  } | null
  weighing: WeighingRecord | null
  /** The report day a save now gets: before the plant's day start it is the day before. Not editable. */
  reportDate: string
  /** The weighbridge of this PC (`mst_controller.pc_ip`), which a save records; null when the PC is not set up. */
  weighbridge: string | null
  /** The PC's weighbridge normally weighs unmanned (a kiosk reader), so a console weight needs a reason. */
  isUnmannedLane: boolean
  /** This PC's address as the API sees it, to set as `pc_ip` when the PC is not set up. */
  pcIp: string
  /** CCTV of this PC's weighbridge, one per barrier side; empty when the PC is not set up. */
  cameras: WeighbridgeCamera[]
  tareHistory: WeighingTareHistory
  /** A weight that broke a limit and waits for a manager or a security card; nothing can be saved meanwhile. */
  hold: WeighingHoldInfo | null
  dos: WeighingDoLine[]
  qualities: WeighingQualityLine[]
}

export type WeighingHoldReason = 'OVER_TARE' | 'OVER_DO'

export interface WeighingHoldInfo {
  reason: WeighingHoldReason
  message: string
  weightKg: string
  /** The tare (over tare) or net (over DO) that broke the limit. */
  checkedKg: string
  limitMinKg: string | null
  limitMaxKg: string | null
  heldAt: string
  /** Weighed at the kiosk, so a security card there can also send the truck back. */
  atKiosk: boolean
}

export interface WeighbridgeCamera {
  /** `side_a` is where a truck enters to weigh in, `side_b` where it enters to weigh out. */
  side: string
  /** MJPEG stream from `mst_controller.cctv_stream_url`; null until one is set or when it is not safe to show. */
  streamUrl: string | null
}

/** The last completed tares of the same plate, newest first, to check the tare against. */
export interface WeighingTareHistory {
  records: {
    weighingNumber: string
    weighedAt: string
    tareKg: string
  }[]
  /** Lowest to highest of the last 5 tares widened by the margin; null with fewer than 5. */
  range: {
    minKg: string
    maxKg: string
  } | null
  marginKg: string
  /** This trip's tare is checked against the range: a JUL truck at weigh in. */
  isChecked: boolean
}

const text = (max: number) => z.string().trim().max(max).default('')

const weightKg = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,3})?$/, {
    error: () => t('validation.enter_the_weight_in_kg'),
  })
  .refine((value) => Number(value) > 0, {
    error: () => t('validation.the_weight_must_be_more'),
  })

/** QC values are short numbers in WB.NET (at most 10 characters). */
const qcValue = z
  .string()
  .trim()
  .regex(/^(\d{1,6}(\.\d{1,3})?)?$/, {
    error: () => t('validation.enter_a_number_up'),
  })
  .default('')

const reportDate = z.iso.date({
  error: () => t('validation.enter_the_report_date'),
})

/** Header fields the weight-transaction form lets the operator correct. */
const headerInput = {
  deliveryNote: text(50),
  isDifferentEstate: z.boolean().default(false),
  ticketRemark: text(250),
  reportRemark: text(250),
  sealNumber: text(100),
  additionalInfo: text(250),
}

/** Why a weight is typed at the console on a weighbridge that normally weighs unmanned; required there. */
const manualReason = z.string().trim().max(200).default('')

/** The report date and weighbridge are set by the API from the time and the operator's PC. */
export const weighingFirstInput = z.object({
  ...headerInput,
  weightKg,
  manualReason,
})
export type WeighingFirstInput = z.input<typeof weighingFirstInput>
export type WeighingFirstData = z.output<typeof weighingFirstInput>

/** The mill (factory) QC values are typed at the second weight. */
export const weighingQualityInput = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, {
      error: () => t('validation.enter_the_qc_code'),
    })
    .max(20),
  factoryValue: qcValue,
})

export const weighingSecondInput = z.object({
  ...headerInput,
  weightKg,
  manualReason,
  qualities: z.array(weighingQualityInput).max(30).default([]),
})
export type WeighingSecondInput = z.input<typeof weighingSecondInput>
export type WeighingSecondData = z.output<typeof weighingSecondInput>

/** The settled weight on the indicator of the calling PC's weighbridge. */
export interface WeighbridgeIndicatorReading {
  weighbridge: string
  weightKg: string
  readAt: string
}

export interface WeighingSaved {
  registrationId: string
  registrationNumber: string
  weighingNumber: string
  step: WeighingStep
  netKg: string | null
  isOverTare: boolean
  stageCode: string
  /** Set when the CCTV check failed: the weight is kept and the truck waits for a manager. */
  cctvMessage: string | null
}

const reason = (message: () => string) => z.string().trim().min(3, { error: message }).max(500)

/** Cancels a truck after its first weight; it leaves without the second weight. */
/** Frees this PC's weighbridge from a truck that tapped in but leaves without a weight. */
export const weighbridgeReleaseInput = z.object({
  registrationId: z.uuid(),
  reason: z
    .string()
    .trim()
    .min(3, {
      error: () => t('validation.enter_why_the_weighbridge'),
    })
    .max(250),
})
export type WeighbridgeReleaseInput = z.input<typeof weighbridgeReleaseInput>
export type WeighbridgeReleaseData = z.output<typeof weighbridgeReleaseInput>

export const weighingCancelInput = z.object({
  reason: reason(() => t('validation.enter_why_the_truck')),
})
export type WeighingCancelInput = z.input<typeof weighingCancelInput>

export interface WeighingCancelled {
  registrationId: string
  registrationNumber: string
  /** Null when the truck is cancelled before its first weight. */
  weighingNumber: string | null
  /** The truck is cancelled, but its weighbridge could not be freed: someone must look there. */
  needsLaneCheck: boolean
}

/** Header fields that can be corrected after the second weight; the weights cannot. */
export const weighingCorrectionInput = z.object({
  reportDate,
  deliveryNote: headerInput.deliveryNote,
  ticketRemark: headerInput.ticketRemark,
  reportRemark: headerInput.reportRemark,
  sealNumber: headerInput.sealNumber,
  additionalInfo: headerInput.additionalInfo,
  reason: reason(() => t('validation.enter_why_the_data')),
})
export type WeighingCorrectionInput = z.input<typeof weighingCorrectionInput>
export type WeighingCorrectionData = z.output<typeof weighingCorrectionInput>
export type WeighingCorrectionField = Exclude<keyof WeighingCorrectionData, 'reason'>

export interface WeighingCorrection {
  correctedAt: string
  correctedBy: string
  reason: string
  changes: {
    field: WeighingCorrectionField
    before: string | null
    after: string | null
  }[]
}

/** Reasons to print a ticket again, as in WB.NET; every copy after the first needs one. */
export const ticketReprintReasons = [
  'WB.NET ERROR',
  'PRINTER ERROR/KERTAS RUSAK',
  'SPLIT DO',
  'SALAH TEKAN TOMBOL SAVE ATAU SAVE PRINT',
  'REVISI DATA TIMBANGAN (DO, TRANSPORTER, NO POL, DRIVER, QUALITY, RELASI)',
  'VIEW TIKET',
  'TIKET TIMBANGAN HILANG',
] as const
export type TicketReprintReason = (typeof ticketReprintReasons)[number]

export const weighingTicketPrintInput = z.object({
  reason: z.enum(ticketReprintReasons).optional(),
})
export type WeighingTicketPrintInput = z.input<typeof weighingTicketPrintInput>

/** The weighing ticket as text for the 76 mm weighbridge printer; copyNumber is the copy the next print gets. */
export interface WeighingTicket {
  registrationId: string
  registrationNumber: string
  weighingNumber: string
  plateNumber: string
  copyNumber: number
  printed: boolean
  /** True while the truck waits at registration out (ACTIVE, regist_out): the ticket is only a preview then. */
  awaitingCheckOut: boolean
  /** Received is gross − tare: WB IN − WB OUT for a truck that unloads, WB OUT − WB IN for one that loads. */
  weights: {
    firstWeightKg: string
    firstWeighedAt: string
    secondWeightKg: string | null
    secondWeighedAt: string | null
    receivedKg: string
    deductionKg: string
    netKg: string
  }
  dos: {
    doNumber: string
    receivedKg: string | null
    deductedKg: string | null
    netKg: string | null
  }[]
  text: string
  details: Omit<WeighingCorrectionData, 'reason'>
  corrections: WeighingCorrection[]
}
