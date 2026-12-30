import { t } from '@awb/i18n'
import { z } from 'zod'

export const loginSchema = z.object({
  username: z.string().trim().min(1, t('common.username_is_required')).max(254),
  password: z
    .string()
    .min(1, t('common.password_is_required'))
    .refine(
      (value) => new TextEncoder().encode(value).length <= 72,
      t('common.password_exceeds_72_bytes'),
    ),
  rememberMe: z.boolean(),
})
