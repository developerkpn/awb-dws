import { z } from 'zod'

export const mobileUpdateQuerySchema = z.object({
  currentVersionCode: z.coerce.number().int().min(1),
})
