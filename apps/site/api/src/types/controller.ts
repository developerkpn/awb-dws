import type { z } from 'zod'
import type { gateConfigSchema } from '../config/controllers'
import type { LaneTapResult } from './lane'

export type GateConfig = z.infer<typeof gateConfigSchema>

/** One active row of mst_controller. Several rows may share a host:port (one board serving both WB sides). */
export type ControllerConfig = {
  id: number
  host: string
  port: number
  usage: string | null
  wbSide: string | null
  isWbController: boolean
  sensorCount: number
  gate: GateConfig
}

/** The mst_controller rows of one board (same host:port); never empty. */
export type ControllerBoard = [ControllerConfig, ...ControllerConfig[]]

export type ControllerMessage =
  | { type: 'tap'; reader: number; cardNumber: string }
  | { type: 'pong' }
  | { type: 'relay'; output: number; on: boolean }
  | { type: 'inputs'; inputs: Record<number, boolean> }
  | { type: 'unknown'; text: string }

export type BarrierState =
  'CLOSED_IDLE' | 'OPEN_WAITING_VEHICLE' | 'VEHICLE_PRESENT' | 'ALL_CLEAR_HOLD' | 'CLOSING'

export type BarrierAction =
  | { send: string }
  | { log: string; level: 'info' | 'warning' }
  | { alert: 'barrier_blocked'; openSeconds: number; inputs: Record<number, boolean> }

export type ControllerStatus = 'connecting' | 'connected' | 'disconnected'

export type ControllerConnectionEvents = {
  message: [ControllerMessage]
  status: [ControllerStatus]
}

export type TapSource = 'controller' | 'gate_api'

export type GateTapResult = {
  outcome: 'opened' | 'recorded' | 'rejected' | 'bypass' | 'ignored'
  message: string
  /** Row the tap was resolved to (the matching side when one board serves both). */
  controller: ControllerConfig
  /** Result of the barrier open the tap asked for; null when nothing was sent. */
  command: GateCommandResult | null
  registrationId?: string
  stageCode?: string
}

export type GateTapInput = {
  controllers: ControllerBoard
  cardNumber: string
  source: TapSource
  /** Reader number of the tap (`:W<n>`); null when an HTTP tap names none. */
  reader: number | null
  /** Opens the given WB row's barrier; without one, the board's first WB row. */
  open: (controller?: ControllerConfig) => GateCommandResult
}

export type GateHandlers = {
  onTap: (input: GateTapInput) => Promise<GateTapResult>
  onKioskTap: (input: KioskTapInput) => Promise<LaneTapResult>
  onEvent: (input: { controller: ControllerConfig; eventType: string; detail?: string }) => void
}

/** A tap on a kiosk reader (`kiosk_reader`, `capture_reader` or the USB reader of `kiosk_ip`) belongs to the lane session. */
export type KioskTapInput = {
  controller: ControllerConfig
  cardNumber: string
  reader: import('./lane').KioskReader
}

export type GateCommandResult = 'sent' | 'not_connected' | 'not_found' | 'not_applicable'

/** One physical barrier of a board: the WB row that drives it and its auto-close, if any. */
export type BarrierSlot = {
  config: ControllerConfig
  autoClose: import('../devices/controller/barrier-auto-close').BarrierAutoClose | null
}

/** The truck a weighbridge is taken by, from its tap-in there. */
export type TruckOnWeighbridge = {
  /** Weighbridge code (controller usage), e.g. WB1. */
  usage: string
  /** The tap-in that holds a manned weighbridge; null for a lane session. */
  tapId: string | null
  tappedAt: Date
  registrationId: string
  registrationNumber: string
  plateNumber: string
  stageCode: string
  /** The lane phase on an unmanned weighbridge; such a truck is not released by hand. */
  lanePhase: string | null
}
