import { z } from 'zod'
import type { WeighingType } from './registration'

/** WB.NET "Mulai Penimbangan", 2X: the first weight at stage wb_in, the second at wb_out. */
export const weighingSteps = ['FIRST', 'SECOND'] as const
export const weighingStep = z.enum(weighingSteps)
export type WeighingStep = z.infer<typeof weighingStep>

export const weighingStatuses = ['OPEN', 'COMPLETED'] as const
export type WeighingStatus = (typeof weighingStatuses)[number]

/** Trucks waiting at the weighbridge; no step means both. */
export const weighingQueueQuery = z.object({
  step: weighingStep.optional(),
  search: z.string().trim().max(100).optional(),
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
  deductions: {
    code: string
    name: string | null
    percent: string | null
    deductionKg: string | null
    unitQuantity: string | null
    isReturn: boolean
  }[]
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
  destinations: {
    code: string
    name: string | null
  }[]
  weighing: WeighingRecord | null
  dos: WeighingDoLine[]
  qualities: WeighingQualityLine[]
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

/** Header fields the weight-transaction form lets the operator correct. */
const headerInput = {
  reportDate: z.iso.date('Enter the report date'),
  deliveryNote: text(50),
  isDifferentEstate: z.boolean().default(false),
  ticketRemark: text(250),
  reportRemark: text(250),
  sealNumber: text(100),
  additionalInfo: text(250),
}

export const weighingFirstInput = z.object({
  ...headerInput,
  weightKg,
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
  stageCode: string
}
