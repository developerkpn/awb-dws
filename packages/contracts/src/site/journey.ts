/** What happened to a truck, from registration to check-out; kept for statistics. */
export const journeyEventCodes = [
  'REGISTERED',
  'TAP',
  'KIOSK_TAP',
  'CCTV_CHECKED',
  'WEIGHED_IN',
  'WEIGHED_OUT',
  'WEIGHING_REFUSED',
  'WEIGHING_HELD',
  'HOLD_DECIDED',
  'WEIGHING_CANCELLED',
  'TICKET_CORRECTED',
  'TICKET_PRINTED',
  'WEIGHBRIDGE_RELEASED',
  'STAGE_SUBMITTED',
  'MANAGER_DECIDED',
  'LAB_HOLD_DECIDED',
  'CHECKED_OUT',
] as const

export type JourneyEventCode = (typeof journeyEventCodes)[number]

/** Where the event came from: the plant console, a kiosk lane, the mobile apps, a gate controller or the API itself. */
export type JourneyEventSource = 'CONSOLE' | 'KIOSK' | 'MOBILE' | 'CONTROLLER' | 'SYSTEM'

export interface JourneyEvent {
  id: string
  event: JourneyEventCode
  source: JourneyEventSource
  occurredAt: string
  flowCode: string | null
  /** The stage before the event, when the event moved the truck. */
  fromStageCode: string | null
  stageCode: string | null
  /** The user who acted, and a readable name for whoever acted (username, security card holder, controller). */
  doneBy: string | null
  actor: string | null
  cardNumber: string | null
  weighbridge: string | null
  weightKg: string | null
  message: string | null
  detail: unknown
}

export interface JourneyLog {
  registrationId: string
  registrationNumber: string | null
  plateNumber: string | null
  events: JourneyEvent[]
}
