import { z } from 'zod'

const gateType = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.enum(['IN', 'OUT']))

const usage = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{1,20}$/)
  .optional()

export const cctvGateQuery = z.object({ gate_type: gateType })

export const cctvStartInput = z.object({
  registration_id: z.string().trim().min(1),
  gate_type: gateType,
  usage,
})

export const cctvDetectInput = cctvStartInput.extend({
  timeout: z.coerce.number().int().min(5).max(60).default(15),
})

export const cctvStreamParams = z.object({
  port: z.coerce.number().int().min(1).max(65535),
  label: z.enum(['side_a', 'side_b', 'main']),
})
