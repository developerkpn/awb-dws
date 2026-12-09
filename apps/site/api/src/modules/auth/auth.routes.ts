import { Router } from 'express'
import { parseZodForMobile } from '../../lib/mobile-response'
import { requireMobileToken } from '../../middlewares/token-auth'
import { mobileLoginSchema } from './auth.schema'
import authService, { formatAuthUser } from './auth.service'
import type { MobileAuthenticatedRequest } from '../../types/tcs'

const router = Router()

router.post('/login', async (req, res) => {
  const input = parseZodForMobile(mobileLoginSchema, req.body)
  const result = await authService.login(input.username, input.password)

  res.json({
    success: true,
    message: 'Login successful',
    data: result,
  })
})

router.get('/me', requireMobileToken, (req: MobileAuthenticatedRequest, res) => {
  res.json({
    success: true,
    data: {
      user: formatAuthUser(req.mobileUser!),
    },
  })
})

export default router
