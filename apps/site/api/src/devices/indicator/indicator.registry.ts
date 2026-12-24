import { EventEmitter } from 'node:events'
import { Socket } from 'node:net'
import { env } from '../../config/env'
import { LineReader, parseIndicatorLine, READ_WEIGHT } from './indicator.protocol'
import type {
  IndicatorConfig,
  IndicatorFrame,
  IndicatorLaneState,
  IndicatorReading,
} from '../../types/indicator'

const FRESH_MS = 3_000
/** An indicator that sends nothing this long is treated as gone and reconnected. */
const SILENT_MS = 10_000
const ASK_MS = 250
/** An unanswered question is repeated only after this long, so late answers do not pile up. */
const ANSWER_MS = 1_000
/** Damaged lines are logged at most this often per lane. */
const DAMAGED_LOG_MS = 60_000
/** Fixed, not growing: a truck on the scale waits for the weight to come back. */
const RETRY_MS = 3_000

const lanes = new Map<string, IndicatorLaneState>()
const damaged = new Map<string, { count: number; loggedAt: number }>()

/** Before the first frame nothing was read since the API started: a session from before then is not trusted. */
const STARTED_AT = Date.now()

/** Emits `reading` (lane, reading) for every frame, so the kiosk can show the live weight. */
export const indicatorEvents = new EventEmitter<{ reading: [string, IndicatorReading] }>()

/**
 * Stable = within WB_STABLE_TOLERANCE_KG of where it settled for WB_STABLE_SECONDS, and this exact weight was
 * read before: a digit damaged into another digit in one line never counts.
 */
export function noteFrame(lane: string, frame: IndicatorFrame, now = Date.now()): IndicatorReading {
  const previous = lanes.get(lane)
  // Nobody saw the scale during more than 3 s of silence: the weight must settle again, also when it is the same.
  const gap = previous !== undefined && now - previous.reading.at > FRESH_MS

  const moved =
    !previous || gap || Math.abs(frame.kg - previous.anchorKg) > env.WB_STABLE_TOLERANCE_KG

  const anchorKg = moved ? frame.kg : previous.anchorKg
  const since = moved ? now : previous.since
  const seen = moved ? new Map<number, number>() : previous.seen
  const times = (seen.get(frame.kg) ?? 0) + 1

  seen.set(frame.kg, times)

  const reading: IndicatorReading = {
    kg: frame.kg,
    stable: frame.flag !== 'unstable' && times >= 2 && now - since >= env.WB_STABLE_SECONDS * 1000,
    at: now,
  }

  const gapAt = !previous ? STARTED_AT : gap ? now : previous.gapAt

  lanes.set(lane, {
    anchorKg,
    since,
    seen,
    reading,
    gapAt,
  })

  indicatorEvents.emit('reading', lane, reading)

  return reading
}

/** A line that is not a whole weight: it is dropped, and the weight must settle again before it counts. */
export function noteDamaged(lane: string, line: string, now = Date.now()): void {
  const state = lanes.get(lane)

  if (state)
    lanes.set(lane, {
      ...state,
      since: now,
      seen: new Map(),
      reading: {
        ...state.reading,
        stable: false,
      },
    })

  const known = damaged.get(lane)
  const count = (known?.count ?? 0) + 1

  if (known && now - known.loggedAt < DAMAGED_LOG_MS) {
    known.count = count

    return
  }

  damaged.set(lane, {
    count: 0,
    loggedAt: now,
  })

  console.warn(`[indicator ${lane}] ${count} unreadable line(s), last: ${JSON.stringify(line)}`)
}

/** Empty = settled around zero. Far below zero is a scale out of zero, not an empty bridge. */
export function readsEmpty(reading: IndicatorReading | null): boolean {
  return reading !== null && reading.stable && Math.abs(reading.kg) <= env.WB_ZERO_MAX_KG
}

/** The lane's last reading, or null when the indicator sent nothing for 3 s. */
export function currentReading(lane: string, now = Date.now()): IndicatorReading | null {
  const reading = lanes.get(lane)?.reading

  return reading && now - reading.at <= FRESH_MS ? reading : null
}

/** True when the lane's indicator read without a 3 s gap since `since` (ms) and still reads now. */
export function readSteadilySince(lane: string, since: number, now = Date.now()): boolean {
  const state = lanes.get(lane)

  return Boolean(state && currentReading(lane, now) && state.gapAt <= since)
}

export function clearReadings(): void {
  lanes.clear()
  damaged.clear()
}

/** Connects to each indicator (TCP, asked or streaming) and reconnects. Returns a stop function. */
export function startIndicators(configs: IndicatorConfig[]): () => void {
  const stops = configs.map((config) => connect(config))

  return () => {
    for (const stop of stops) stop()
  }
}

function connect({ lane, host, port, mode }: IndicatorConfig): () => void {
  let socket: Socket | null = null
  let timer: NodeJS.Timeout | null = null
  let ticker: NodeJS.Timeout | null = null
  let stopped = false
  /** Whether the indicator answers; logged only when it changes, so a dead one does not fill the log. */
  let up: boolean | null = null

  const noteUp = (now: boolean, reason = '') => {
    if (up === now) return

    up = now

    console.log(
      `[indicator ${lane}] ${now ? 'connected' : 'disconnected'} ${host}:${port} (${now ? mode : reason})`,
    )
  }

  const open = () => {
    const reader = new LineReader()
    const current = new Socket()
    let heardAt = Date.now()
    let askedAt: number | null = null
    let reason = 'closed by the indicator'

    socket = current
    current.setEncoding('latin1')
    current.setKeepAlive(true, 5_000)
    current.setNoDelay(true)

    // A power-cycled indicator sends no FIN. Not a socket timeout: our own questions would keep resetting it.
    ticker = setInterval(() => {
      const now = Date.now()

      if (now - heardAt >= SILENT_MS) {
        reason = `no data for ${SILENT_MS / 1_000} s`
        current.destroy()

        return
      }

      if (mode !== 'ask' || current.readyState !== 'open') return

      if (askedAt !== null && now - askedAt < ANSWER_MS) return

      askedAt = now
      current.write(READ_WEIGHT)
    }, ASK_MS)

    current.on('data', (chunk: string) => {
      heardAt = Date.now()
      noteUp(true)

      for (const line of reader.push(chunk)) {
        askedAt = null

        const frame = parseIndicatorLine(line)

        if (frame) noteFrame(lane, frame)
        else noteDamaged(lane, line)
      }
    })

    current.on('error', (error: NodeJS.ErrnoException) => {
      reason = error.code ?? error.message
    })

    current.on('close', () => {
      if (ticker) clearInterval(ticker)

      if (stopped) return

      noteUp(false, reason)
      timer = setTimeout(open, RETRY_MS)
    })

    current.connect(port, host)
  }

  open()

  return () => {
    stopped = true

    if (timer) clearTimeout(timer)

    if (ticker) clearInterval(ticker)

    socket?.destroy()
  }
}
