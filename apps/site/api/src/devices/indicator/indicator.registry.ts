import { EventEmitter } from 'node:events'
import { Socket } from 'node:net'
import { env } from '../../config/env'
import { LineReader, parseIndicatorLine } from './indicator.protocol'
import type {
  IndicatorConfig,
  IndicatorFrame,
  IndicatorLaneState,
  IndicatorReading,
} from '../../types/indicator'

const FRESH_MS = 3_000
const RETRY_MIN_MS = 3_000
const RETRY_MAX_MS = 60_000

const lanes = new Map<string, IndicatorLaneState>()

/** Emits `reading` (lane, reading) for every frame, so the kiosk can show the live weight. */
export const indicatorEvents = new EventEmitter<{ reading: [string, IndicatorReading] }>()

/** Stable = within WB_STABLE_TOLERANCE_KG of where it settled for WB_STABLE_SECONDS. */
export function noteFrame(lane: string, frame: IndicatorFrame, now = Date.now()): IndicatorReading {
  const previous = lanes.get(lane)
  const moved = !previous || Math.abs(frame.kg - previous.anchorKg) > env.WB_STABLE_TOLERANCE_KG
  const anchorKg = moved ? frame.kg : previous.anchorKg
  const since = moved ? now : previous.since

  const reading: IndicatorReading = {
    kg: frame.kg,
    stable: frame.flag !== 'unstable' && now - since >= env.WB_STABLE_SECONDS * 1000,
    at: now,
  }

  lanes.set(lane, {
    anchorKg,
    since,
    reading,
  })

  indicatorEvents.emit('reading', lane, reading)

  return reading
}

/** The lane's last reading, or null when the indicator sent nothing for 3 s. */
export function currentReading(lane: string, now = Date.now()): IndicatorReading | null {
  const reading = lanes.get(lane)?.reading

  return reading && now - reading.at <= FRESH_MS ? reading : null
}

export function clearReadings(): void {
  lanes.clear()
}

/** Connects to each indicator (TCP, continuous output) and reconnects with backoff. Returns a stop function. */
export function startIndicators(configs: IndicatorConfig[]): () => void {
  const stops = configs.map((config) => connect(config))

  return () => {
    for (const stop of stops) stop()
  }
}

function connect({ lane, host, port }: IndicatorConfig): () => void {
  let socket: Socket | null = null
  let timer: NodeJS.Timeout | null = null
  let delay = RETRY_MIN_MS
  let stopped = false

  const open = () => {
    const reader = new LineReader()
    const current = new Socket()

    socket = current
    current.setEncoding('latin1')

    current.on('connect', () => {
      delay = RETRY_MIN_MS
      console.log(`[indicator ${lane}] connected ${host}:${port}`)
    })

    current.on('data', (chunk: string) => {
      for (const line of reader.push(chunk)) {
        const frame = parseIndicatorLine(line)

        if (frame) noteFrame(lane, frame)
      }
    })

    current.on('error', () => undefined)

    current.on('close', () => {
      if (stopped) return

      timer = setTimeout(open, delay)
      delay = Math.min(delay * 2, RETRY_MAX_MS)
    })

    current.connect(port, host)
  }

  open()

  return () => {
    stopped = true

    if (timer) clearTimeout(timer)

    socket?.destroy()
  }
}
