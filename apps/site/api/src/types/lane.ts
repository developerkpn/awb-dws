import type { LaneScreenEvent, LaneWeightEvent, WbSessionPhase, WeighingForm } from '@awb/contracts'
import type { GateCommandResult } from './controller'

/** Which kiosk reader was tapped: the data reader, the capture reader, or the one reader doing both. */
export type KioskReader = 'data' | 'capture' | 'both'

export type LaneTapInput = {
  lane: string
  cardNumber: string
  reader: KioskReader
}

export type LaneTapResult = {
  ok: boolean
  lane: string
  phase: WbSessionPhase
  message: string
  registrationId?: string
  weighingNumber?: string
  command?: GateCommandResult
}

export type LaneHubEvents = { screen: [LaneScreenEvent]; weight: [LaneWeightEvent] }

export type LaneStreamEvent =
  { type: 'screen'; data: LaneScreenEvent } | { type: 'weight'; data: LaneWeightEvent }

/** A truck checked for the lane: its registration and weighing form, or the refusal to send back. */
export type LaneCheck =
  { ok: true; registrationId: string; form: WeighingForm } | { ok: false; result: LaneTapResult }

/** A lane whose truck is sent back: `moved` = the kiosk changed it meanwhile, `stuck` = the truck needs help to leave. */
export type LaneOutcome = 'free' | 'moved' | 'stuck'
