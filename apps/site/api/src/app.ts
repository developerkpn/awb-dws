import cors from 'cors'
import express from 'express'
import type { ErrorRequestHandler } from 'express'
import { errorHandler, requestLanguage, success } from '@awb/server-core'
import { env } from './config/env'
import { controllerStatuses } from './devices'
import { MobileApiError, sendMobileError } from './lib/mobile-response'
import { streamProxy } from './modules/cctv/cctv.routes'
import apiRoutes from './routes'

const mobileErrorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (err instanceof MobileApiError) {
    sendMobileError(res, err.statusCode, err.message, err.errors, err.extra)

    return
  }

  next(err)
}

const app = express()

app.use(cors())
// Registrations carry the driver photo and stage submissions carry inspection/sampling photos.
app.use(express.json({ limit: '25mb' }))
app.use(requestLanguage)

app.get('/health', (_req, res) => {
  res.json(
    success({
      service: 'site-api',
      siteId: env.SITE_ID,
      controllers: controllerStatuses(),
    }),
  )
})

app.get('/cctv-stream/:port/stream/:label.mjpg', streamProxy)
app.use('/api', apiRoutes)
app.use(mobileErrorHandler)
app.use(errorHandler)

export default app
