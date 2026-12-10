import type { LaneScreenEvent, LaneWeightEvent, WbSessionPhase } from '@awb/contracts'
import type { GateCommandResult } from './controller'

export type LaneTapInput = {
  lane: string
  cardNumber: string
  /** Opens the exit barrier once the weight is committed. */
  release: () => GateCommandResult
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
