import type {
  WeighingCorrection,
  WeighingCorrectionData,
  WeighingFirstData,
  WeighingHoldReason,
  WeighingStep,
  weighingQueueQuery,
} from '@awb/contracts'
import type { z } from 'zod'
import type { Prisma } from '../generated/prisma/client'
import type {
  TICKET_INCLUDE,
  WEIGHING_FORM_INCLUDE,
  WEIGHING_QUEUE_INCLUDE,
} from '../modules/weighbridge/weighbridge.repository'

/** A weight in kg as an exact decimal. */
export type Kg = Prisma.Decimal

export type WeighingQueueFilter = z.output<typeof weighingQueueQuery>

export type QueuedRegistration = Prisma.RegistrationGetPayload<{
  include: typeof WEIGHING_QUEUE_INCLUDE
}>

export type TicketRow = Prisma.RegistrationGetPayload<{
  include: typeof TICKET_INCLUDE
}>

export type WeighingFormRow = Prisma.RegistrationGetPayload<{
  include: typeof WEIGHING_FORM_INCLUDE
}>

export interface FirstWeightSave {
  registrationId: string
  numberPrefix: string
  nextStage: string
  header: Omit<WeighingFirstData, 'weightKg' | 'manualReason'>
  reportDate: Date
  weighbridge: string
  weightKg: Prisma.Decimal
  weighedAt: Date
  operatorId: string
  /** Lowest and highest of the plate's last tares when the weighing starts. */
  referenceTare: {
    minKg: Prisma.Decimal | null
    maxKg: Prisma.Decimal | null
    count: number
  }
  /** A JUL tare outside the reference range, saved on a manager's approval. */
  isOverTare: boolean
  /** False when the weight came from the indicator (unmanned kiosk). */
  isManual: boolean
  /** Why a console weight was typed on an unmanned weighbridge. */
  manualReason: string | null
}

export interface SecondWeightSave extends Omit<
  FirstWeightSave,
  'numberPrefix' | 'referenceTare' | 'isOverTare'
> {
  qualities: {
    id: string
    factoryValue: string
  }[]
  grossKg: Prisma.Decimal
  tareKg: Prisma.Decimal
  deductionKg: Prisma.Decimal
  netKg: Prisma.Decimal
  /** Each DO's share of gross less tare (filled in DO order), the deduction it took and its net. */
  doShares: {
    id: string
    receivedKg: Prisma.Decimal
    deductedKg: Prisma.Decimal
    netKg: Prisma.Decimal
  }[]
}

/** A DO's deduction from the registration: fixed kg plus a % of its share of gross less tare. */
export interface DoDeduction {
  fixedKg: Prisma.Decimal
  percent: Prisma.Decimal
}

/** How much of a truck's net one DO takes at weigh out; `planKg` null is no limit. */
export interface DoLimit {
  id: string
  doNumber: string
  planKg: Prisma.Decimal | null
  toleranceKg: Prisma.Decimal
}

export interface WeighingCancelSave {
  registrationId: string
  operatorId: string
  reason: string
  cancelledAt: Date
}

export interface WeighingCorrectionSave {
  registrationId: string
  weighingId: string
  operatorId: string
  reason: string
  header: Omit<WeighingCorrectionData, 'reason' | 'reportDate'>
  reportDate: Date
  changes: WeighingCorrection['changes']
}

/** Everything the weighing ticket prints. */
export interface TicketData {
  company: {
    name: string
    address: string[]
    isBondedZone: boolean
    code: string
    location: string
  }
  reference: string
  reportDate: Date
  /** Per-DO values, one per line on the ticket (several when the truck carries several DOs). */
  doNumbers: string[]
  contractNumbers: string[]
  piNumbers: string[]
  relationNames: string[]
  relationAddresses: string[]
  deliveryNote: string | null
  commodities: string[]
  transactionTypes: string[]
  ticketRemark: string | null
  additionalInfo: string | null
  otherPartyNetKg: string | null
  otherPartyDate: Date | null
  poNumbers: string[]
  stoNumbers: string[]
  /** Each DO's share, printed when the truck carries more than one DO. */
  doShares: {
    doNumber: string
    receivedKg: string | null
    deductedKg: string | null
    netKg: string | null
  }[]
  weights: {
    firstWeighedAt: Date
    secondWeighedAt: Date | null
    grossKg: string | null
    tareKg: string | null
    receivedKg: string
    deductionKg: string | null
    deductionPercent: string
    netKg: string | null
    differenceKg: string
  }
  transport: {
    plateNumber: string
    tankerNumber: string | null
    driverName: string | null
    licenseNumber: string | null
    transporterCode: string | null
    transporterName: string | null
    sealNumber: string | null
  }
  container: {
    containerNumber: string
    sealNumber: string | null
  } | null
  qualities: {
    code: string
    name: string | null
    estateValue: string | null
    factoryValue: string | null
  }[]
  copyNumber: number
  preparedBy: string | null
  printedBy: string
  printedAt: Date
}

/** Where padding goes when a ticket column is filled to its width. */
export type TicketPadSide = 'left' | 'right' | 'both'

export type WeighingHoldRow = Prisma.WeighingHoldGetPayload<object>

export interface WeighingHoldCreate {
  registrationId: string
  step: WeighingStep
  reason: WeighingHoldReason
  weighbridge: string
  kioskLane: string | null
  weightKg: Prisma.Decimal
  checkedKg: Prisma.Decimal
  limitMinKg: Prisma.Decimal | null
  limitMaxKg: Prisma.Decimal | null
  message: string
  /** The submitted form as JSON, saved as it is when a manager approves. */
  header: string
  manualReason: string | null
  operatorId: string
  capturedAt: Date
}

/** The pending manager check a hold opens, when a manager may approve it. */
export interface WeighingHoldCheck {
  flowCode: string
  stageCode: string
  cycleCount: number
  retryCounter: number
}

export interface WeighingHoldDecision {
  status: 'APPROVED' | 'SENT_BACK' | 'REJECTED'
  decidedVia: 'MANAGER' | 'SECURITY_CARD'
  decidedBy: string
  securityCardNumber?: string
  notes?: string | null
}

export type ManagerDecision = 'approve' | 'send_back' | 'reject'
