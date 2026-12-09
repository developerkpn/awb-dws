import { Router } from 'express'
import { ValidationError, success } from '@awb/server-core'
import {
  doQualityListQuery,
  loadingNoteListQuery,
  registrationCardNumber,
  registrationCreateInput,
  registrationListQuery,
} from '@awb/contracts'
import { MobileApiError, parseZodForMobile } from '../../lib/mobile-response'
import { currentOperator, requireAuth } from '../../middlewares/auth'
import { ensureNotReadOnly } from '../../middlewares/readonly-guard'
import { requireMobileToken } from '../../middlewares/token-auth'
import type { MobileAuthenticatedRequest } from '../../types/tcs'
import service from './registration.service'

const router = Router()

router.use(requireAuth)

router.get('/', async (req, res) => {
  res.json(success(await service.list(registrationListQuery.parse(req.query))))
})

router.get('/cards/:cardNumber', async (req, res) => {
  res.json(success(await service.cardStatus(registrationCardNumber.parse(req.params.cardNumber))))
})

router.get('/settings', (_req, res) => {
  res.json(success(service.settings()))
})

router.get('/loading-notes', async (req, res) => {
  const { doNumber } = loadingNoteListQuery.parse(req.query)

  res.json(success(await service.loadingNotes(doNumber)))
})

router.get('/qualities', async (req, res) => {
  const { doNumber } = doQualityListQuery.parse(req.query)

  res.json(success(await service.qualities(doNumber)))
})

router.get('/:id/driver-photo', async (req, res) => {
  const photo = await service.driverPhoto(req.params.id)

  res
    .set('Cache-Control', 'private, max-age=3600')
    .type(photo.mimeType)
    .send(Buffer.from(photo.content))
})

router.post('/:id/exit', async (req, res) => {
  res.json(success(await service.checkOut(req.params.id, currentOperator(req).id)))
})

router.post('/', async (req, res) => {
  const data = registrationCreateInput.parse(req.body)

  res.status(201).json(success(await service.create(data, currentOperator(req).id)))
})

export const mobileRegistrationRouter = Router()

mobileRegistrationRouter.post(
  '/',
  requireMobileToken,
  ensureNotReadOnly,
  async (req: MobileAuthenticatedRequest, res) => {
    const data = parseZodForMobile(registrationCreateInput, req.body)

    try {
      const created = await service.create(data, req.mobileUser!.id)

      res.status(201).json({
        success: true,
        message: 'Registration created successfully.',
        data: created,
      })
    } catch (error) {
      if (error instanceof ValidationError) {
        const errors: Record<string, string[]> = {}
        let firstMessage = error.message

        for (const [key, messages] of Object.entries(error.details)) {
          if (messages && messages.length > 0) {
            errors[key] = messages

            if (firstMessage === error.message) {
              firstMessage = messages[0]!
            }
          }
        }

        throw new MobileApiError(firstMessage, error.statusCode, errors)
      }

      throw error
    }
  },
)

export default router
