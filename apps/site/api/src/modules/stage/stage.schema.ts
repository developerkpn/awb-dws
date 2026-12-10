import { z } from 'zod'
import { SAFE_PHOTO_PREFIX } from '../../lib/photo-url'

export const stageSubmitSchema = z.object({
  registration_id: z.uuid('registration_id is required'),
  status: z.enum(['approved', 'rejected', 'hold', 'started']),
  stage_code: z.string().trim().min(1).optional().nullable(),
  spec_status: z.enum(['in_spec', 'out_spec']).optional().nullable(),
  remarks: z.string().optional().nullable(),
  data: z.record(z.string(), z.unknown()).optional().nullable(),
  photos: z
    .array(
      z
        .string()
        .min(1)
        .refine((photo) => !photo.startsWith('data:') || SAFE_PHOTO_PREFIX.test(photo), {
          message: 'Photos must be JPEG, PNG or WebP',
        }),
    )
    .optional()
    .nullable(),
})

export const lastSubmissionParamsSchema = z.object({
  registrationId: z.uuid(),
  stageCode: z.string().trim().min(1),
})
