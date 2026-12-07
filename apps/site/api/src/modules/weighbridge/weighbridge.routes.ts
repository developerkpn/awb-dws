import { Router } from 'express'
import { success } from '@awb/server-core'
import { weighingFirstInput, weighingQueueQuery, weighingSecondInput } from '@awb/contracts'
import { currentOperator, requireAuth } from '../../middlewares/auth'
import service from './weighbridge.service'

const router = Router()

router.use(requireAuth)

router.get('/queue', async (req, res) => {
  res.json(success(await service.queue(weighingQueueQuery.parse(req.query))))
})

router.get('/:registrationId', async (req, res) => {
  res.json(success(await service.form(req.params.registrationId)))
})

router.post('/:registrationId/first', async (req, res) => {
  const data = weighingFirstInput.parse(req.body)

  res.json(success(await service.first(req.params.registrationId, data, currentOperator(req).id)))
})

router.post('/:registrationId/second', async (req, res) => {
  const data = weighingSecondInput.parse(req.body)

  res.json(success(await service.second(req.params.registrationId, data, currentOperator(req).id)))
})

export default router
