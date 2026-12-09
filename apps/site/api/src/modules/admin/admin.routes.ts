import { Router } from 'express'
import { requireMobileToken } from '../../middlewares/token-auth'
import adminService from './admin.service'
import type { MobileAuthenticatedRequest } from '../../types/tcs'

const router = Router()

router.get(
  '/controllers/health',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const data = await adminService.controllerHealth(req.mobileUser!)

    res.json({
      success: true,
      data,
    })
  },
)

router.get('/cctv/health', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const data = await adminService.cctvHealth(req.mobileUser!)

  res.json({
    success: true,
    data,
  })
})

router.get(
  '/wb-stations/status',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const data = await adminService.wbStationStatus(req.mobileUser!)

    res.json({
      success: true,
      data,
    })
  },
)

router.get('/wb-overview', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const data = await adminService.wbOverview(req.mobileUser!)

  res.json({
    success: true,
    data,
  })
})

export default router
