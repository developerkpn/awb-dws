import type { z } from 'zod'
import type { indicatorSchema } from '../config/indicators'

export type IndicatorConfig = z.infer<typeof indicatorSchema>

export type IndicatorFrame = {
  kg: number
  flag: 'stable' | 'unstable' | null
}

export type IndicatorReading = {
  kg: number
  /** Held within the tolerance for the stable time, read at least twice, and not flagged unstable. */
  stable: boolean
  at: number
}

/** Where the weight settled and since when, to judge stability. */
export type IndicatorLaneState = {
  anchorKg: number
  since: number
  /** How often each weight was read since it settled. */
  seen: Map<number, number>
  reading: IndicatorReading
  /** When frames last resumed after a gap of more than 3 s (ms). */
  gapAt: number
}
