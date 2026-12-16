import type { z } from 'zod'
import type { JourneyEventCode, JourneyEventSource } from '@awb/contracts'
import type { Prisma } from '../generated/prisma/client'
import type { journeyIdParam } from '../modules/journey/journey.schema'

export type JourneyIdParam = z.infer<typeof journeyIdParam>

export type JourneyEventRow = Prisma.JourneyEventGetPayload<object>

/** One event to log; the registration's number, plate, flow and stage are read when it is saved. */
export interface JourneyEventInput {
  registrationId: string
  event: JourneyEventCode
  source: JourneyEventSource
  fromStageCode?: string | null
  /** The user who acted; `actor` names whoever acted when it was no user (a card holder, a controller). */
  doneBy?: string | null
  actor?: string | null
  cardNumber?: string | null
  weighbridge?: string | null
  weightKg?: Prisma.Decimal | string | null
  message?: string | null
  detail?: unknown
}
