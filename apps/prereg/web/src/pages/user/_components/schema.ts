import { t } from '@awb/i18n'
import { z } from 'zod'

export const userFormSchema = z.object({
  name: z.string().trim().min(1, t('user.name_is_required')).max(150),
  username: z
    .string()
    .trim()
    .min(3, t('user.username_must_contain_at_least'))
    .max(100)
    .regex(/^[a-zA-Z0-9_.@-]+$/, t('common.use_letters_numbers_dots_underscores')),
  email: z.union([z.email().max(254), z.literal('')]),
  phone: z.string().trim().max(40),
  accountType: z.enum(['INTERNAL', 'PARTNER']),
  role: z.string().min(1, t('user.choose_a_role')),
  plantIds: z.array(z.uuid()).max(100),
})
