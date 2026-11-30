import type { DoQualityItem, RegistrationCreateData, registrationListQuery } from '@awb/contracts'
import type { z } from 'zod'
import type { Prisma } from '../generated/prisma/client'
import type { REGISTRATION_LIST_INCLUDE } from '../modules/registration/registration.repository'

export type RegistrationListFilter = z.output<typeof registrationListQuery>
export type ListedRegistration = Prisma.RegistrationGetPayload<{
  include: typeof REGISTRATION_LIST_INCLUDE
}>

export interface FlowPlacement {
  flowCode: string
  stageCode: string
}

export interface DecodedPhoto {
  mimeType: string
  content: Uint8Array<ArrayBuffer>
}

/** One QC row of a DO: the item from the commodity's QC list and the estate value the operator typed. */
export type ResolvedQuality = DoQualityItem & { estateValue: string }

/** A DO line after the server filled in what WB.NET takes from the DO register. */
export type ResolvedDoLine = Omit<RegistrationCreateData['dos'][number], 'qualities'> & {
  soItem: string
  stoNumber: string
  quantityKg: string
  qualities: ResolvedQuality[]
}

export type ResolvedRegistration = Omit<RegistrationCreateData, 'dos'> & {
  dos: ResolvedDoLine[]
}
