import { z } from 'zod'
import { preregTruckCodePattern } from '../common/truck-code'
import { syncEnvelope } from './envelope'

export const preregTruckKinds = ['JUL', 'BEL'] as const
export const preregTruckStatuses = ['PENDING', 'READY', 'CANCELLED'] as const

/** One DO (JUL) or PO item (BEL) the truck carries. */
export const preregTruckLine = z.object({
  lineId: z.uuid(),
  documentNumber: z.string(),
  documentItem: z.string().nullable(),
  contractNumber: z.string().nullable(),
  stoNumber: z.string().nullable(),
  material: z.string(),
  description: z.string(),
  sapPlant: z.string(),
  quantity: z.string(),
  uom: z.string(),
  loadingNoteNumber: z.string().nullable(),
})

/** A prereg truck as the plant sees it; the outbox only sends READY and CANCELLED. */
export const preregTruck = z.object({
  truckCode: z.string().regex(preregTruckCodePattern),
  siteId: z.string(),
  kind: z.enum(preregTruckKinds),
  status: z.enum(preregTruckStatuses),
  registrationNumber: z.string(),
  partner: z.object({
    code: z.string(),
    name: z.string(),
  }),
  driverLicenseNumber: z.string().nullable(),
  driverName: z.string().nullable(),
  plateNumber: z.string().nullable(),
  loadingDate: z.iso.date().nullable(),
  mediaTransport: z.string(),
  remark: z.string().nullable(),
  lines: z.array(preregTruckLine).min(1),
  changedAt: z.iso.datetime(),
})

export type PreregTruckLine = z.infer<typeof preregTruckLine>
export type PreregTruck = z.infer<typeof preregTruck>

export const preregTruckEvent = syncEnvelope(preregTruck).extend({
  eventType: z.literal('prereg_truck.changed'),
})

export type PreregTruckEvent = z.infer<typeof preregTruckEvent>

/** HO fallback lookup by truck code or by prereg number, for the calling plant only. */
export const preregTruckQuery = z
  .object({
    code: z.string().trim().toUpperCase().max(60).optional(),
    number: z.string().trim().toUpperCase().max(60).optional(),
  })
  .refine((query) => Boolean(query.code) !== Boolean(query.number), {
    message: 'Supply either a truck code or a prereg number',
  })

export type PreregTruckQuery = z.infer<typeof preregTruckQuery>
