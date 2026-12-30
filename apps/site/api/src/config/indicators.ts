import { z } from 'zod'
import { env } from './env'

export const indicatorSchema = z.object({
  lane: z.string().trim().toUpperCase().min(1).max(20),
  host: z.string().trim().min(1),
  port: z.coerce.number().int().min(1).max(65535),
  /** ask: send `RW` for every weight. listen: the indicator streams by itself and nothing is sent. */
  mode: z.enum(['ask', 'listen']).default('ask'),
})

/** INDICATORS env: the scale indicator of each weighbridge lane. */
export function loadIndicators() {
  return z.array(indicatorSchema).parse(JSON.parse(env.INDICATORS))
}
