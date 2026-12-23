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
  /** Supplier (purchase) or customer (sale): the DO relations, joined. */
  relationName: z.string().nullable().optional(),
  /** The WB IN weight; null before it. */
  firstWeightKg: z.string().nullable().optional(),
  /** Average of the plate's last tares (Tarra Default); null without history. */
  defaultTareKg: z.string().nullable().optional(),
  /** This trip's tare is checked against the plate's history (Tarra Ulang T/F). */
  isTareChecked: z.boolean().optional(),
  /** Fixed deduction of the DOs, in kg. */
  deductionKg: z.string().optional(),
  /** The different percentage deductions of the DOs, e.g. ["2"]; empty when there are none. */
  deductionPercents: z.array(z.string()).optional(),
  /** Sortation (sortase) deduction; not recorded yet. */
  sortationKg: z.string().nullable().optional(),
})
export type LaneTruck = z.infer<typeof laneTruck>

export const laneScreenEvent = z.object({
  laneId: z.string(),
  phase: wbSessionPhase,
  journeyId: z.string().optional(),
  message: z.string().optional(),
  /** Why the last kiosk tap was refused (e.g. weight not stable); shown with the prompt. */
  notice: z.string().optional(),
  /** True when the data and weighing taps share one kiosk reader. */
  sameReader: z.boolean().optional(),
  truck: laneTruck.optional(),
  weighingNumber: z.string().optional(),
  weightKg: z.string().optional(),
  netKg: z.string().nullable().optional(),
  /** When an open session (after tap 1) expires; the kiosk goes back to idle then. */
  expiresAt: z.iso.datetime().optional(),
  /** A CCTV hold: the truck waits on the bridge for a manager, so the kiosk keeps this screen. */
  held: z.boolean().optional(),
  /** The truck cannot leave until someone acts (barrier still closed): the kiosk keeps this screen too. */
  needsHelp: z.boolean().optional(),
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
