import { z } from 'zod'

export const labLeaderCommodityQuerySchema = z.object({
  commodity: z.string().trim().optional(),
})

export const labLeaderHistoryQuerySchema = z.object({
  commodity: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
})

export const labLeaderRegistrationParamSchema = z.object({
  registrationId: z.uuid(),
})

export const labLeaderBaPdfQuerySchema = z.object({
  decision_id: z.uuid().optional(),
})

export const labLeaderDecisionBodySchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().max(1000).optional().nullable(),
    notes: z.string().max(1000).optional().nullable(),
    ba_number: z.string().max(100).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    const note = (val.note ?? val.notes ?? '').trim()

    if (val.decision === 'reject' && note.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Catatan wajib diisi untuk Reject.',
        path: ['note'],
      })
    }
  })

export const fcmTokenBodySchema = z.object({
  device_token: z.string().trim().min(1, 'The device_token field is required.'),
  platform: z.string().trim().max(20).optional(),
})
