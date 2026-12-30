import { Router } from 'express'
import { success } from '@awb/server-core'
import { accountLanguageInput, operatorLoginInput } from '@awb/contracts'
import { currentOperator, readToken, requireAuth, sessionCookie } from '../../middlewares/auth'
import { parseZodForMobile } from '../../lib/mobile-response'
import { requireMobileToken } from '../../middlewares/token-auth'
import { mobileLoginSchema } from './auth.schema'
import service, { formatAuthUser } from './auth.service'
import type { MobileAuthenticatedRequest } from '../../types/tcs'

const router = Router()

router.post('/login', async (req, res) => {
  const input = operatorLoginInput.parse(req.body)
  const result = await service.login(input, req.ip ?? 'unknown')

  // Remember me keeps the cookie across browser restarts; otherwise it ends with the browser.
  res.setHeader(
    'Set-Cookie',
    sessionCookie(result.token, input.rememberMe ? result.expiresAt : undefined),
  )

  res.json(success({ user: result.user }))
})

router.get('/me', requireAuth, (req, res) => {
  res.json(
    success({
      user: currentOperator(req),
    }),
  )
})

router.patch('/language', requireAuth, async (req, res) => {
  await service.setLanguage(currentOperator(req).id, accountLanguageInput.parse(req.body))
  res.status(204).end()
})

router.post('/logout', async (req, res) => {
  const token = readToken(req)

  if (token) await service.logout(token)

  res.setHeader('Set-Cookie', sessionCookie('', new Date(0)))
  res.status(204).end()
})

export const mobileAuthRouter = Router()

mobileAuthRouter.post('/login', async (req, res) => {
  const input = parseZodForMobile(mobileLoginSchema, req.body)

  const result = await service.mobileLogin(
    input.username,
    input.password,
    req.ip ?? 'unknown',
    input.rememberMe,
  )

  res.json({
    success: true,
    message: 'Login successful',
    data: result,
  })
})

mobileAuthRouter.get('/me', requireMobileToken, (req: MobileAuthenticatedRequest, res) => {
  res.json({
    success: true,
    data: {
      user: formatAuthUser(req.mobileUser!),
    },
  })
})

export default router
