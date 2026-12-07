import type { WeighingFirstData, weighingQueueQuery } from '@awb/contracts'
import type { z } from 'zod'
import type { Prisma } from '../generated/prisma/client'
import type {
  WEIGHING_FORM_INCLUDE,
  WEIGHING_QUEUE_INCLUDE,
} from '../modules/weighbridge/weighbridge.repository'

/** A weight in kg as an exact decimal. */
export type Kg = Prisma.Decimal

export type WeighingQueueFilter = z.output<typeof weighingQueueQuery>

export type QueuedRegistration = Prisma.RegistrationGetPayload<{
  include: typeof WEIGHING_QUEUE_INCLUDE
}>

export type WeighingFormRow = Prisma.RegistrationGetPayload<{
  include: typeof WEIGHING_FORM_INCLUDE
}>

export interface FirstWeightSave {
  registrationId: string
  numberPrefix: string
  nextStage: string
  header: Omit<WeighingFirstData, 'weightKg' | 'reportDate'>
  reportDate: Date
  weightKg: Prisma.Decimal
  weighedAt: Date
  operatorId: string
}

export interface SecondWeightSave extends Omit<FirstWeightSave, 'numberPrefix'> {
  qualities: {
    id: string
    factoryValue: string
  }[]
  grossKg: Prisma.Decimal
  tareKg: Prisma.Decimal
  deductionKg: Prisma.Decimal
  netKg: Prisma.Decimal
}
