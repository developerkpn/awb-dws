import { z } from 'zod'

export const stageSubmitSchema = z.object({
  registration_id: z.uuid('registration_id is required'),
  status: z.enum(['approved', 'rejected', 'hold', 'started']),
  stage_code: z.string().trim().min(1).optional().nullable(),
  spec_status: z.enum(['in_spec', 'out_spec']).optional().nullable(),
  remarks: z.string().optional().nullable(),
  data: z.record(z.string(), z.unknown()).optional().nullable(),
  photos: z.array(z.string().min(1)).optional().nullable(),
})

export const lastSubmissionParamsSchema = z.object({
  registrationId: z.uuid(),
  stageCode: z.string().trim().min(1),
})
