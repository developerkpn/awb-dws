import { Router } from 'express'
import { parseZodForMobile } from '../../lib/mobile-response'
import { ensureNotReadOnly } from '../../middlewares/readonly-guard'
import { requireMobileToken } from '../../middlewares/token-auth'
import {
  blacklistActionBodySchema,
  blacklistIdParamSchema,
  blacklistListQuerySchema,
} from './driver-blacklist.schema'
import driverBlacklistService from './driver-blacklist.service'
import type { MobileAuthenticatedRequest } from '../../types/tcs'

const router = Router()

router.get(
  '/driver-blacklist',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const query = parseZodForMobile(blacklistListQuerySchema, req.query)
    const data = await driverBlacklistService.listInfractions(req.mobileUser!, query)

    res.json({
      success: true,
      data,
    })
  },
)

router.post(
  '/driver-blacklist/:id/blacklist',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const { id } = parseZodForMobile(blacklistIdParamSchema, req.params)
    const body = parseZodForMobile(blacklistActionBodySchema, req.body ?? {})

    const result = await driverBlacklistService.blacklistDriver(req.mobileUser!, id, body.remarks)

    res.json({
      success: true,
      message: result.message,
      data: result.data,
    })
  },
)

router.post(
  '/driver-blacklist/:id/unblacklist',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const { id } = parseZodForMobile(blacklistIdParamSchema, req.params)
    const result = await driverBlacklistService.unblacklistDriver(req.mobileUser!, id)

    res.json({
      success: true,
      message: result.message,
      data: result.data,
    })
  },
)

export default router
