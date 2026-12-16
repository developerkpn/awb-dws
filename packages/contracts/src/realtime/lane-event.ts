import { z } from 'zod'

export const wbSessionPhase = z.enum([
  'IDLE',
  'ENTRY_ALLOWED',
  'POSITION_WAIT',
  'POSITIONED',
  'TAP1_VERIFIED',
  'READY_TO_CAPTURE',
  'CAPTURED',
  'COMMITTED',
  'EXIT_AUTHORIZED',
  'PLATFORM_CLEAR',
  'RELEASED',
  'FAULT',
])
export type WbSessionPhase = z.infer<typeof wbSessionPhase>

/** What the kiosk shows after tap 1: the driver checks it before tap 2. */
export const laneTruck = z.object({
  registrationNumber: z.string(),
  plateNumber: z.string(),
  driverName: z.string(),
  step: z.enum(['FIRST', 'SECOND']),
  doNumbers: z.array(z.string()),
  commodityName: z.string().nullable(),
})
export type LaneTruck = z.infer<typeof laneTruck>

export const laneScreenEvent = z.object({
  laneId: z.string(),
  phase: wbSessionPhase,
  journeyId: z.string().optional(),
  message: z.string().optional(),
  truck: laneTruck.optional(),
  weighingNumber: z.string().optional(),
  weightKg: z.string().optional(),
  netKg: z.string().nullable().optional(),
  /** When an open session (after tap 1) expires; the kiosk goes back to idle then. */
  expiresAt: z.iso.datetime().optional(),
  /** A CCTV hold: the truck waits on the bridge for a manager, so the kiosk keeps this screen. */
  held: z.boolean().optional(),
  at: z.iso.datetime(),
})
export type LaneScreenEvent = z.infer<typeof laneScreenEvent>

/** Live indicator reading pushed to the kiosk while it is open. */
export const laneWeightEvent = z.object({
  laneId: z.string(),
  kg: z.string(),
  stable: z.boolean(),
  at: z.iso.datetime(),
})
export type LaneWeightEvent = z.infer<typeof laneWeightEvent>
