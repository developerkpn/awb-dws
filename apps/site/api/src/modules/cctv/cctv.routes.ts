import { Router } from 'express'
import type { RequestHandler } from 'express'
import { CustomError, success } from '@awb/server-core'
import { env } from '../../config/env'
import { requireAuth, sameOrigin } from '../../middlewares/auth'
import { cctvDetectInput, cctvGateQuery, cctvStartInput, cctvStreamParams } from './cctv.schema'
import service from './cctv.service'

const router = Router()

router.use(sameOrigin, requireAuth)

/** Detection and force-validate run only where CCTV_TEST_ENDPOINTS allows them. */
const testOnly: RequestHandler = (_req, _res, next) => {
  if (env.CCTV_TEST_ENDPOINTS !== 'true')
    throw new CustomError('CCTV test endpoints are off (CCTV_TEST_ENDPOINTS)', 403)

  next()
}

router.post('/session/start', async (req, res) => {
  const input = cctvStartInput.parse(req.body)

  res.json(success(await service.start(input.registration_id, input.gate_type, input.usage)))
})

router.post('/session/stop/:registrationId', async (req, res) => {
  const { gate_type } = cctvGateQuery.parse(req.body ?? {})

  res.json(success(await service.stop(String(req.params.registrationId), gate_type)))
})

router.get('/session/status/:registrationId', async (req, res) => {
  const { gate_type } = cctvGateQuery.parse(req.query)

  res.json(success(await service.status(String(req.params.registrationId), gate_type)))
})

router.post('/session/force-validate/:registrationId', testOnly, async (req, res) => {
  const { gate_type } = cctvGateQuery.parse(req.body ?? {})

  res.json(success(await service.forceValidate(String(req.params.registrationId), gate_type)))
})

router.post('/detect', testOnly, async (req, res) => {
  const input = cctvDetectInput.parse(req.body)

  res.json(
    success(
      await service.detect(input.registration_id, input.gate_type, input.usage, input.timeout),
    ),
  )
})

export default router

/**
 * GET /cctv-stream/:port/stream/:label.mjpg without login: the Android app loads it without a token.
 * Only known stream ports, with a cap on viewers per port.
 */
export const streamProxy: RequestHandler = async (req, res) => {
  const { port, label } = cctvStreamParams.parse(req.params)
  const { upstream, release } = await service.stream(port, label)

  res.on('close', () => {
    release()
    upstream.destroy()
  })

  upstream.on('close', () => res.end())
  res.status(upstream.statusCode ?? 502)

  for (const header of ['content-type', 'cache-control'])
    if (upstream.headers[header]) res.setHeader(header, upstream.headers[header])

  upstream.pipe(res)
}
