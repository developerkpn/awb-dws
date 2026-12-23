import { EventEmitter } from 'node:events'
import type { LaneScreenEvent } from '@awb/contracts'
import { env } from '../config/env'
import { indicatorEvents } from '../devices'
import type { LaneHubEvents, LaneStreamEvent } from '../types/lane'

const WEIGHT_INTERVAL_MS = 300
/** A call for help stays at least this long, also when the truck was not on the bridge yet. */
const HELP_MIN_MS = 20_000

const hub = new EventEmitter<LaneHubEvents>()
const lastScreen = new Map<string, LaneScreenEvent>()
const lastWeightAt = new Map<string, number>()

hub.setMaxListeners(100)

export function publishScreen(event: LaneScreenEvent): void {
  lastScreen.set(event.laneId, event)
  hub.emit('screen', event)
}

export function lastScreenOf(lane: string): LaneScreenEvent | undefined {
  return lastScreen.get(lane)
}

indicatorEvents.on('reading', (lane, reading) => {
  const shown = lastScreen.get(lane)

  // The truck that needed help has left, e.g. through a barrier opened by hand.
  if (
    shown?.needsHelp &&
    reading.stable &&
    reading.kg <= env.WB_ZERO_MAX_KG &&
    reading.at - Date.parse(shown.at) > HELP_MIN_MS
  )
    publishScreen({
      laneId: lane,
      phase: 'IDLE',
      at: new Date(reading.at).toISOString(),
    })

  if (reading.at - (lastWeightAt.get(lane) ?? 0) < WEIGHT_INTERVAL_MS) return

  lastWeightAt.set(lane, reading.at)

  hub.emit('weight', {
    laneId: lane,
    kg: String(reading.kg),
    stable: reading.stable,
    at: new Date(reading.at).toISOString(),
  })
})

/** Listens to one lane's screen and weight events; returns the unsubscribe function. */
export function subscribeLane(
  lane: string,
  listener: (event: LaneStreamEvent) => void,
): () => void {
  const onScreen = (data: LaneScreenEvent) => {
    if (data.laneId === lane)
      listener({
        type: 'screen',
        data,
      })
  }

  const onWeight = (data: LaneHubEvents['weight'][0]) => {
    if (data.laneId === lane)
      listener({
        type: 'weight',
        data,
      })
  }

  hub.on('screen', onScreen)
  hub.on('weight', onWeight)

  return () => {
    hub.off('screen', onScreen)
    hub.off('weight', onWeight)
  }
}
