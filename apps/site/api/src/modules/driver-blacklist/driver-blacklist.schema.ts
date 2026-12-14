import { z } from 'zod'

export const blacklistIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
})

export const blacklistListQuerySchema = z.object({
  status: z.enum(['flagged', 'blacklisted']).optional(),
  search: z.string().trim().optional(),
})

export const blacklistActionBodySchema = z.object({
  remarks: z.string().trim().max(1000).optional().nullable(),
})
