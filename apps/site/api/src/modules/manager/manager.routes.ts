import { Router, type Request } from 'express'
import { parseZodForMobile } from '../../lib/mobile-response'
import { ensureNotReadOnly } from '../../middlewares/readonly-guard'
import { requireMobileToken } from '../../middlewares/token-auth'
import {
  cancelDecisionBodySchema,
  cctvOverrideBodySchema,
  managerCctvPhotoBodySchema,
  managerCheckDecisionBodySchema,
  managerCheckParamSchema,
  managerDateWindowQuerySchema,
  managerFcmTokenBodySchema,
  managerIdParamSchema,
  managerPhotoImageQuerySchema,
  managerPhotoParamSchema,
  managerRegistrationsQuerySchema,
  managerRequestParamSchema,
  manualTapBodySchema,
  readoptDecisionBodySchema,
  requestListQuerySchema,
} from './manager.schema'
import managerService from './manager.service'
import type { MobileAuthenticatedRequest } from '../../types/tcs'

const router = Router()

/** Scheme and host the app called, so photo URLs work from the phone. */
const baseUrlOf = (req: Request) => `${req.protocol}://${req.get('host')}`

router.get('/overview', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const query = parseZodForMobile(managerDateWindowQuerySchema, req.query)
  const data = await managerService.overview(req.mobileUser!, query)

  res.json({
    success: true,
    message: 'Manager overview retrieved',
    data,
  })
})

router.get('/registrations', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const query = parseZodForMobile(managerRegistrationsQuerySchema, req.query)
  const data = await managerService.registrations(req.mobileUser!, query)

  res.json({
    success: true,
    message: 'Manager registrations retrieved',
    data,
  })
})

router.get(
  '/registrations/:id',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const { id } = parseZodForMobile(managerIdParamSchema, req.params)
    const data = await managerService.show(req.mobileUser!, id, baseUrlOf(req))

    res.json({
      success: true,
      message: 'Registration detail retrieved',
      data,
    })
  },
)

router.get('/photos/:photoId', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const { photoId } = parseZodForMobile(managerPhotoParamSchema, req.params)
  const data = await managerService.photo(req.mobileUser!, photoId, baseUrlOf(req))

  res.json({
    success: true,
    message: 'Photo retrieved',
    data,
  })
})

router.get('/photos/:photoId/image', async (req, res) => {
  const { photoId } = parseZodForMobile(managerPhotoParamSchema, req.params)
  const { exp, sig } = parseZodForMobile(managerPhotoImageQuerySchema, req.query)
  const image = await managerService.photoImage(photoId, exp, sig)

  res.setHeader('Content-Type', image.contentType)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'private, max-age=3600')
  res.send(image.bytes)
})

// Read only, so ho_manager may use it too; it stays POST because the app sends the path in the body.
router.post('/cctv-photo', requireMobileToken, (req: MobileAuthenticatedRequest, res) => {
  const { path } = parseZodForMobile(managerCctvPhotoBodySchema, req.body ?? {})
  const bytes = managerService.cctvPhoto(req.mobileUser!, path)

  res.setHeader('Content-Type', 'image/jpeg')
  res.send(bytes)
})

router.post(
  '/checks/:checkId/decision',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const { checkId } = parseZodForMobile(managerCheckParamSchema, req.params)
    const body = parseZodForMobile(managerCheckDecisionBodySchema, req.body ?? {})

    const result = await managerService.decideManagerCheck(
      req.mobileUser!,
      checkId,
      body.decision,
      body.notes,
    )

    res.json({
      success: true,
      message: result.message,
      data: result.data,
    })
  },
)

router.post(
  '/registrations/:id/cctv-override',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const { id } = parseZodForMobile(managerIdParamSchema, req.params)
    const body = parseZodForMobile(cctvOverrideBodySchema, req.body ?? {})

    const result = await managerService.cctvOverride(req.mobileUser!, id, body.decision, body.notes)

    res.json({
      success: true,
      message: result.message,
      ...(result.data ? { data: result.data } : {}),
    })
  },
)

router.post(
  '/registrations/:id/manual-tap',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const { id } = parseZodForMobile(managerIdParamSchema, req.params)
    const body = parseZodForMobile(manualTapBodySchema, req.body ?? {})
    const result = await managerService.manualTap(req.mobileUser!, id, body.notes)

    res.json({
      success: true,
      message: result.message,
      data: result.data,
    })
  },
)

router.get(
  '/readopt-requests',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const query = parseZodForMobile(requestListQuerySchema, req.query)
    const data = await managerService.readoptRequests(req.mobileUser!, query.status)

    res.json({
      success: true,
      data,
    })
  },
)

router.post(
  '/readopt-requests/:requestId/decision',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const { requestId } = parseZodForMobile(managerRequestParamSchema, req.params)
    const body = parseZodForMobile(readoptDecisionBodySchema, req.body ?? {})

    const result = await managerService.decideReadoptRequest(req.mobileUser!, requestId, body)

    res.json({
      success: true,
      message: result.message,
      data: result.data,
    })
  },
)

router.get('/cancel-requests', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const query = parseZodForMobile(requestListQuerySchema, req.query)
  const data = await managerService.cancelRequests(req.mobileUser!, query.status)

  res.json({
    success: true,
    data,
  })
})

router.post(
  '/cancel-requests/:requestId/decision',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const { requestId } = parseZodForMobile(managerRequestParamSchema, req.params)
    const body = parseZodForMobile(cancelDecisionBodySchema, req.body ?? {})

    const result = await managerService.decideCancelRequest(
      req.mobileUser!,
      requestId,
      body.decision,
      body.note,
    )

    res.json({
      success: true,
      message: result.message,
      data: result.data,
    })
  },
)

router.get(
  '/bypass-card-usage',
  requireMobileToken,
  async (req: MobileAuthenticatedRequest, res) => {
    const query = parseZodForMobile(managerDateWindowQuerySchema, req.query)
    const data = await managerService.bypassCardUsage(req.mobileUser!, query)

    res.json({
      success: true,
      data,
    })
  },
)

router.post(
  '/fcm-token',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const body = parseZodForMobile(managerFcmTokenBodySchema, req.body ?? {})

    await managerService.registerFcmToken(req.mobileUser!, body)

    res.json({
      success: true,
      message: 'Device token registered.',
    })
  },
)

router.get('/report', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const query = parseZodForMobile(managerDateWindowQuerySchema, req.query)
  const data = await managerService.buildReport(req.mobileUser!, query)

  res.json({
    success: true,
    message: 'Manager report retrieved',
    data,
  })
})

router.get('/report/export', requireMobileToken, async (req: MobileAuthenticatedRequest, res) => {
  const query = parseZodForMobile(managerDateWindowQuerySchema, req.query)
  const file = await managerService.exportReportWorkbook(req.mobileUser!, query)

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')

  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`)
  res.setHeader('Content-Length', String(file.bytes.length))
  res.send(file.bytes)
})

export default router
