import { z } from 'zod'

export const mobileLoginSchema = z.object({
  username: z.string().trim().min(1, 'The username field is required.'),
  password: z.string().min(1, 'The password field is required.'),
  rememberMe: z.boolean().optional().default(true),
})
