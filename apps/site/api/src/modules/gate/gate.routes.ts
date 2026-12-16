import { Router } from 'express'
import { success } from '@awb/server-core'
import { gateOpenInput, gateSirenInput, gateTapInput, type GateTapResponse } from '@awb/contracts'
import { z } from 'zod'
import { clientIp } from '../../lib/client-ip'
import { currentOperator, requireAuth, sameOrigin } from '../../middlewares/auth'
import service from './gate.service'

const router = Router()
const controllerId = z.coerce.number().int().positive()

/** Readers post from their own IP, so the caller's address names the controller. */
router.post('/tap', async (req, res) => {
  const { card_no: cardNumber, reader } = gateTapInput.parse(req.body)
  const tapped = await service.tapOverHttp(clientIp(req), cardNumber, reader)

  if ('lane' in tapped) {
    const { lane, controller } = tapped

    const body: GateTapResponse = {
      success: lane.ok,
      message: lane.message,
      outcome: lane.ok ? 'recorded' : 'rejected',
      command: lane.command ?? null,
      data: {
        card_no: cardNumber,
        controller_ip: controller.host,
        wb_usage: controller.usage,
        wb_side: controller.wbSide,
        registration_id: lane.registrationId ?? null,
        stage_code: null,
        lane_phase: lane.phase,
        weighing_number: lane.weighingNumber ?? null,
      },
    }

    res.status(body.success ? 200 : 403).json(body)

    return
  }

  const result = tapped.gate

  const body: GateTapResponse = {
    success: result.outcome !== 'rejected',
    message: result.message,
    outcome: result.outcome,
    command: result.command,
    data: {
      card_no: cardNumber,
      controller_ip: result.controller.host,
      wb_usage: result.controller.usage,
      wb_side: result.controller.wbSide,
      registration_id: result.registrationId ?? null,
      stage_code: result.stageCode ?? null,
    },
  }

  res.status(body.success ? 200 : 403).json(body)
})

router.post('/:controllerId/open', sameOrigin, requireAuth, async (req, res) => {
  const { reason } = gateOpenInput.parse(req.body ?? {})

  res.json(
    success(
      await service.openByHand(
        controllerId.parse(req.params.controllerId),
        reason,
        currentOperator(req).username,
      ),
    ),
  )
})

router.post('/:controllerId/siren', sameOrigin, requireAuth, (req, res) => {
  const { seconds } = gateSirenInput.parse(req.body ?? {})

  res.json(success(service.siren(controllerId.parse(req.params.controllerId), seconds)))
})

export default router
