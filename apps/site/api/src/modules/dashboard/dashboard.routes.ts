import { Router } from 'express'
import { parseZodForMobile } from '../../lib/mobile-response'
import { requireMobileToken } from '../../middlewares/token-auth'
import { dashboardStationsQuerySchema } from './dashboard.schema'
import dashboardService from './dashboard.service'
import type { MobileAuthenticatedRequest } from '../../types/tcs'

const router = Router()

router.get('/stations', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const query = parseZodForMobile(dashboardStationsQuerySchema, req.query)
  const result = await dashboardService.getStations(req.mobileUser!, query)

  res.json({
    success: true,
    message: 'Dashboard statistics retrieved',
    data: result.data,
    meta: result.meta,
  })
})

export default router
