import type { Prisma } from '../generated/prisma/client'
import type {
  REPORT_REGISTRATION_INCLUDE,
  REPORT_WEIGHING_INCLUDE,
} from '../modules/report/report.repository'

export type Kg = Prisma.Decimal

export type ReportWeighingRow = Prisma.WeighingGetPayload<{
  include: typeof REPORT_WEIGHING_INCLUDE
}>

export type ReportRegistrationRow = Prisma.RegistrationGetPayload<{
  include: typeof REPORT_REGISTRATION_INCLUDE
}>

/** The sender's nets recorded on one DO. */
export type SenderNets = Pick<ReportRegistrationRow['dos'][number], 'otherPartyNet' | 'factoryNet'>

export interface WeighingDateQuery {
  from?: Date
  to?: Date
  /** Start and end of the period as moments, for trucks that have no report date yet. */
  registeredFrom?: Date
  registeredBefore?: Date
  includeOpen: boolean
  take?: number
}

export interface TransactionMeta {
  name: string
  direction: 'I' | 'O' | null
  isReturn: boolean
}

/** One DO of one weighing, with the weights that belong to that DO. */
export interface FlattenedWeighingLine {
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
  doStoNumber: string | null
  soItem: string | null
  doSapNumber: string | null
  doSapItem: string | null
  loadingQuantity: Kg | null
  otherPartyReference: string | null
  additionalInfo: string | null
  qStandard: string | null
  storageCode: string | null
  tank: string | null
  conversionNet: Kg | null
  conversionUnit: string | null
  gunnyCount: Kg | null
  copraCount: Kg | null
  materialStuffing: Kg | null
  internalNumber: string | null
  estateQuality: string | null
  factoryQuality: string | null
  qualityDeduction: Kg | null
  registeredAt: string | null
  checkedOutAt: string | null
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
  firstWeighbridge: string | null
  secondWeighbridge: string | null
  otherPartyGross: Kg | null
  otherPartyTare: Kg | null
  otherPartyNet: Kg | null
  factoryGross: Kg | null
  factoryTare: Kg | null
  factoryReceived: Kg | null
  factoryDeduction: Kg | null
  factoryNet: Kg | null
  diff: Kg | null
  diffPercent: string | null
  lossKg: Kg
  ticketRemark: string | null
  reportRemark: string | null
  differentHour: string | null
  createdByName: string | null
  revisedByName: string | null
}
