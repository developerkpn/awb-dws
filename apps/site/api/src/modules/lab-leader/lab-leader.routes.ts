import { Router } from 'express'
import { parseZodForMobile } from '../../lib/mobile-response'
import { ensureNotReadOnly } from '../../middlewares/readonly-guard'
import { requireMobileToken } from '../../middlewares/token-auth'
import {
  fcmTokenBodySchema,
  labLeaderBaPdfQuerySchema,
  labLeaderCommodityQuerySchema,
  labLeaderDecisionBodySchema,
  labLeaderHistoryQuerySchema,
  labLeaderRegistrationParamSchema,
} from './lab-leader.schema'
import labLeaderService from './lab-leader.service'
import type { MobileAuthenticatedRequest } from '../../types/tcs'

const router = Router()

router.get('/holds', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const query = parseZodForMobile(labLeaderCommodityQuerySchema, req.query)
  const result = await labLeaderService.listHolds(req.mobileUser!, query.commodity)

  res.json({
    success: true,
    message: 'Lab holds waiting for a decision',
    data: result.data,
    commodities: result.commodities,
  })
})

router.get('/history', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const query = parseZodForMobile(labLeaderHistoryQuerySchema, req.query)

  const data = await labLeaderService.listHistory(
    req.mobileUser!,
    query.commodity,
    query.limit ?? 50,
  )

  res.json({
    success: true,
    message: 'Decided lab holds',
    data,
  })
})

router.post(
  '/holds/:registrationId/decision',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const { registrationId } = parseZodForMobile(labLeaderRegistrationParamSchema, req.params)

    const body = parseZodForMobile(labLeaderDecisionBodySchema, req.body ?? {})
    const result = await labLeaderService.decideHold(req.mobileUser!, registrationId, body)

    res.json({
      success: true,
      message: result.message,
      random_check: result.random_check,
      data: result.data,
    })
  },
)

router.get(
  '/holds/:registrationId/ba-pdf',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const { registrationId } = parseZodForMobile(labLeaderRegistrationParamSchema, req.params)

    const query = parseZodForMobile(labLeaderBaPdfQuerySchema, req.query)

    const pdf = await labLeaderService.buildBaPdf(
      req.mobileUser!,
      registrationId,
      query.decision_id,
    )

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${pdf.filename}"`)
    res.send(pdf.bytes)
  },
)

router.post(
  '/fcm-token',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const body = parseZodForMobile(fcmTokenBodySchema, req.body ?? {})

    await labLeaderService.registerFcmToken(req.mobileUser!, body)

    res.json({
      success: true,
      message: 'Device token registered.',
    })
  },
)

export default router
