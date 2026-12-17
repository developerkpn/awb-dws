import type { DriverVehicleApprovedEvent, PreregTruckEvent } from '@awb/contracts'

export interface PullResult {
  success: boolean
  disconnected: boolean
  processedCount: number
  lastSequence: number
  totalMessages?: number
  error?: string
  ackPending?: boolean
  blockedSequence?: number
  status?: number
}

/** An outbox message this plant understands: the event, the id its payload owns, and how to store it. */
export interface SyncHandler {
  event: DriverVehicleApprovedEvent | PreregTruckEvent
  owner: string
  apply: (sequenceNumber: number) => Promise<{ applied: boolean }>
}
