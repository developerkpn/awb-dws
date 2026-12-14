import { z } from 'zod'

export const managerDateWindowQuerySchema = z.object({
  date_from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'date_from must be YYYY-MM-DD')
    .optional(),
  date_to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'date_to must be YYYY-MM-DD')
    .optional(),
  commodity: z.string().trim().optional(),
  cutoff_hour: z.coerce.number().int().min(0).max(23).optional(),
})

export const managerRegistrationsQuerySchema = z.object({
  search: z.string().trim().optional(),
  qc_status: z.union([z.string(), z.array(z.string())]).optional(),
  commodity: z.union([z.string(), z.array(z.string())]).optional(),
  transaction_type: z.string().trim().optional(),
  status: z.string().trim().optional(),
  stage_code: z.string().trim().optional(),
  date_from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  date_to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
})

export const managerIdParamSchema = z.object({
  id: z.uuid(),
})

export const managerPhotoParamSchema = z.object({
  photoId: z.uuid(),
})

export const managerPhotoImageQuerySchema = z.object({
  exp: z.coerce.number().int(),
  sig: z.string().min(1).max(100),
})

export const managerCheckParamSchema = z.object({
  checkId: z.uuid(),
})

export const managerRequestParamSchema = z.object({
  requestId: z.uuid(),
})

export const managerCheckDecisionBodySchema = z.object({
  decision: z.enum(['approve', 'send_back', 'reject']),
  notes: z.string().max(1000).optional().nullable(),
})

export const cctvOverrideBodySchema = z.object({
  decision: z.enum(['approve', 'reject']),
  notes: z.string().max(1000).optional().nullable(),
})

export const manualTapBodySchema = z.object({
  notes: z.string().trim().min(3, 'Please enter the reason for the manual tap.').max(500),
})

export const managerCctvPhotoBodySchema = z.object({
  path: z.string().trim().min(1, 'No path provided'),
})

export const requestListQuerySchema = z.object({
  status: z.string().trim().optional(),
})

export const readoptDecisionBodySchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    stage_action: z.enum(['continue', 'redo']).optional().nullable(),
    note: z.string().max(500).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.decision === 'approve' && !val.stage_action) {
      ctx.addIssue({
        code: 'custom',
        message: 'stage_action is required when approving readopt.',
        path: ['stage_action'],
      })
    }

    if (val.decision === 'reject' && val.stage_action) {
      ctx.addIssue({
        code: 'custom',
        message: 'stage_action must be omitted when rejecting.',
        path: ['stage_action'],
      })
    }
  })

export const cancelDecisionBodySchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().max(500).optional().nullable(),
})

export const managerFcmTokenBodySchema = z.object({
  device_token: z.string().trim().min(1, 'The device_token field is required.'),
  platform: z.string().trim().max(20).optional(),
})
