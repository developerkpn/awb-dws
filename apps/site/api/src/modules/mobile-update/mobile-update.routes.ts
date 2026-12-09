import { Router } from 'express'
import { parseZodForMobile } from '../../lib/mobile-response'
import { requireMobileToken } from '../../middlewares/token-auth'
import { mobileUpdateQuerySchema } from './mobile-update.schema'
import mobileUpdateService from './mobile-update.service'

const router = Router()

router.get('/android', requireMobileToken, (req, res) => {
  const { currentVersionCode } = parseZodForMobile(mobileUpdateQuerySchema, req.query)
  const data = mobileUpdateService.getAndroidMetadata(currentVersionCode)

  res.json({
    success: true,
    message: 'Android update metadata retrieved.',
    data,
  })
})

router.get('/android/download', (_req, res) => {
  const url = mobileUpdateService.getDownloadUrl()

  res.redirect(302, url)
})

export default router
