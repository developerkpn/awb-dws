import { request as httpRequest } from 'node:http'
import { Router } from 'express'
import type { RequestHandler } from 'express'
import { CustomError, success } from '@awb/server-core'
import { env } from '../../config/env'
import { requireAuth, sameOrigin } from '../../middlewares/auth'
import repository from './cctv.repository'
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
 * GET /cctv-stream/:port/stream/:label.mjpg: the camera's MJPEG from its streamer.
 * Open like the old TCS path, because the Android app loads it without a token; only known stream ports.
 */
export const streamProxy: RequestHandler = async (req, res) => {
  const { port, label } = cctvStreamParams.parse(req.params)

  if (!(await repository.knownPorts()).has(port)) throw new CustomError('Unknown stream port', 404)

  const upstream = httpRequest(
    {
      host: env.CCTV_STREAM_HOST,
      port,
      path: `/stream/${label}.mjpg`,
      timeout: 5000,
    },
    (stream) => {
      res.status(stream.statusCode ?? 502)

      for (const header of ['content-type', 'cache-control'])
        if (stream.headers[header]) res.setHeader(header, stream.headers[header])

      stream.pipe(res)
    },
  )

  upstream.on('timeout', () => upstream.destroy())

  upstream.on('error', () => {
    if (!res.headersSent)
      res.status(502).json({
        success: false,
        message: 'Stream unavailable',
      })
    else res.end()
  })

  req.on('close', () => upstream.destroy())
  upstream.end()
}
