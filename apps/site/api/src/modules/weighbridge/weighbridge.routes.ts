import { Router } from 'express'
import { success } from '@awb/server-core'
import {
  weighingCancelInput,
  weighingCorrectionInput,
  weighingFirstInput,
  weighingQueueQuery,
  weighingSecondInput,
  weighingTicketPrintInput,
  weighbridgeReleaseInput,
} from '@awb/contracts'
import { clientIp } from '../../lib/client-ip'
import { currentOperator, requireAuth } from '../../middlewares/auth'
import service from './weighbridge.service'

const router = Router()

router.use(requireAuth)

router.get('/queue', async (req, res) => {
  res.json(success(await service.queue(weighingQueueQuery.parse(req.query), clientIp(req))))
})

router.post('/release', async (req, res) => {
  const data = weighbridgeReleaseInput.parse(req.body)

  res.json(success(await service.release(data, clientIp(req), currentOperator(req).username)))
})

router.get('/indicator', async (req, res) => {
  res.json(success(await service.readIndicator(clientIp(req))))
})

router.get('/:registrationId', async (req, res) => {
  res.json(success(await service.form(req.params.registrationId, clientIp(req))))
})

router.post('/:registrationId/first', async (req, res) => {
  const data = weighingFirstInput.parse(req.body)

  res.json(
    success(
      await service.first(req.params.registrationId, data, currentOperator(req).id, clientIp(req)),
    ),
  )
})

router.post('/:registrationId/second', async (req, res) => {
  const data = weighingSecondInput.parse(req.body)

  res.json(
    success(
      await service.second(req.params.registrationId, data, currentOperator(req).id, clientIp(req)),
    ),
  )
})

router.get('/:registrationId/ticket', async (req, res) => {
  res.json(success(await service.ticket(req.params.registrationId, currentOperator(req).id)))
})

router.post('/:registrationId/ticket/print', async (req, res) => {
  const { reason } = weighingTicketPrintInput.parse(req.body ?? {})

  res.json(
    success(await service.printTicket(req.params.registrationId, reason, currentOperator(req).id)),
  )
})

router.post('/:registrationId/cancel', async (req, res) => {
  const { reason } = weighingCancelInput.parse(req.body)

  res.json(success(await service.cancel(req.params.registrationId, reason, currentOperator(req))))
})

router.put('/:registrationId/correction', async (req, res) => {
  const data = weighingCorrectionInput.parse(req.body)

  res.json(success(await service.correct(req.params.registrationId, data, currentOperator(req).id)))
})

export default router
