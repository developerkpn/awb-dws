import { Router } from 'express'
import { parseZodForMobile } from '../../lib/mobile-response'
import { ensureNotReadOnly } from '../../middlewares/readonly-guard'
import { requireMobileToken } from '../../middlewares/token-auth'
import { lastSubmissionParamsSchema, stageSubmitSchema } from './stage.schema'
import stageService from './stage.service'
import type { MobileAuthenticatedRequest } from '../../types/tcs'

const router = Router()

router.post(
  '/stages/submit',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const input = parseZodForMobile(stageSubmitSchema, req.body)

    const result = await stageService.submit(
      req.mobileUser!,
      input,
      (req.body ?? {}) as Record<string, unknown>,
    )

    res.json({
      success: true,
      message: result.random_check
        ? 'Submission sent for manager random check.'
        : 'Stage submitted successfully.',
      random_check: result.random_check,
      ba_number: result.ba_number,
      data: result.submission,
    })
  },
)

router.get(
  '/registrations/:registrationId/stages/:stageCode/last-submission',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const { registrationId, stageCode } = parseZodForMobile(lastSubmissionParamsSchema, req.params)

    const data = await stageService.latestForStage(registrationId, stageCode)

    res.json({
      success: true,
      data,
    })
  },
)

export default router
