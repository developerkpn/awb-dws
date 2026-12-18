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

/** One QC row of the truck: the item from the commodity's QC list and the estate value the operator typed. */
export type ResolvedQuality = DoQualityItem & { estateValue: string }

/** A DO line after the server filled in what WB.NET takes from the DO register. Only the first DO has QC rows. */
export type ResolvedDoLine = RegistrationCreateData['dos'][number] & {
  soItem: string
  stoNumber: string
  quantityKg: string
  // SAP plan of the loading note and SAP's over-delivery tolerance in %; empty when not read.
  loadingNotePlannedKg: string
  sapOverDeliveryPercent: string
  qualities: ResolvedQuality[]
}

export type ResolvedRegistration = Omit<RegistrationCreateData, 'dos' | 'qualities'> & {
  destinationCode: string
  destinationName: string | null
  dos: ResolvedDoLine[]
}
