import { z } from 'zod'
import type { WeighingType } from './registration'

/** WB.NET "Mulai Penimbangan", 2X: the first weight at stage wb_in, the second at wb_out. */
export const weighingSteps = ['FIRST', 'SECOND'] as const
export const weighingStep = z.enum(weighingSteps)
export type WeighingStep = z.infer<typeof weighingStep>

export const weighingStatuses = ['OPEN', 'COMPLETED', 'CANCELLED'] as const
export type WeighingStatus = (typeof weighingStatuses)[number]

/** Trucks waiting at the weighbridge; no step means both. from/to filter the registration day. */
export const weighingQueueQuery = z
  .object({
    step: weighingStep.optional(),
    search: z.string().trim().max(100).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'The start date is after the end date',
    path: ['to'],
  })
export type WeighingQueueQuery = z.input<typeof weighingQueueQuery>

export interface WeighingQueueItem {
  registrationId: string
  registrationNumber: string
  cardNumber: string | null
  plateNumber: string
  driverName: string | null
  transporterName: string | null
  registeredAt: string
  step: WeighingStep
  weighingNumber: string | null
  firstWeightKg: string | null
  firstWeighedAt: string | null
  dos: {
    doNumber: string
    transactionCode: string
    commodityName: string | null
  }[]
}

/** A DO of the truck. Outstanding is the DO quantity less the net of other trucks already weighed out on it. */
export interface WeighingDoLine {
  lineNumber: number
  transactionCode: string
  transactionName: string | null
  doNumber: string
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
  otherPartyNet: string | null
  /** Fixed deduction in kg, from the registration. */
  deductionKg: string
  /** Percentage deductions; they apply to gross less tare at the second weight. */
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
    netKg: string | null
  } | null
  /** Storage (destination) of the truck, from the registration. */
  destination: {
    code: string
    name: string | null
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
  tareHistory: WeighingTareHistory
  dos: WeighingDoLine[]
  qualities: WeighingQualityLine[]
}

/** The last completed tares of the same plate, newest first, to check the tare against. */
export interface WeighingTareHistory {
  records: {
    weighingNumber: string
    weighedAt: string
    tareKg: string
  }[]
  averageKg: string | null
  /** The truck's min/max tare when its commodity checks it; a tare outside is marked over tare. */
  range: {
    minKg: string | null
    maxKg: string | null
  } | null
}

const text = (max: number) => z.string().trim().max(max).default('')

const weightKg = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,3})?$/, 'Enter the weight in kg (up to 3 decimals)')
  .refine((value) => Number(value) > 0, 'The weight must be more than 0 kg')

/** QC values are short numbers in WB.NET (at most 10 characters). */
const qcValue = z
  .string()
  .trim()
  .regex(/^(\d{1,6}(\.\d{1,3})?)?$/, 'Enter a number (up to 3 decimals)')
  .default('')

const reportDate = z.iso.date('Enter the report date')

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
  code: z.string().trim().toUpperCase().min(1, 'Enter the QC code').max(20),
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

const reason = (message: string) => z.string().trim().min(3, message).max(500)

/** Cancels a truck after its first weight; it leaves without the second weight. */
export const weighingCancelInput = z.object({
  reason: reason('Enter why the weighing is cancelled'),
})
export type WeighingCancelInput = z.input<typeof weighingCancelInput>

export interface WeighingCancelled {
  registrationId: string
  registrationNumber: string
  weighingNumber: string
}

/** Header fields that can be corrected after the second weight; the weights cannot. */
export const weighingCorrectionInput = z.object({
  reportDate,
  deliveryNote: headerInput.deliveryNote,
  ticketRemark: headerInput.ticketRemark,
  reportRemark: headerInput.reportRemark,
  sealNumber: headerInput.sealNumber,
  additionalInfo: headerInput.additionalInfo,
  reason: reason('Enter why the data is corrected'),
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
  text: string
  details: Omit<WeighingCorrectionData, 'reason'>
  corrections: WeighingCorrection[]
}
