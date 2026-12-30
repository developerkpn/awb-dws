import type { ErrorRequestHandler } from 'express'
import { z } from 'zod'
import { t } from '@awb/i18n'

/** The only errors services should throw; errorHandler turns them into HTTP responses. */
export class CustomError extends Error {
  readonly statusCode: number

  constructor(message: string, statusCode = 500) {
    super(message)
    this.name = 'CustomError'
    this.statusCode = statusCode
  }
}

export class NotFoundError extends CustomError {
  constructor(message = t('common.not_found')) {
    super(message, 404)
    this.name = 'NotFoundError'
  }
}

export class ValidationError extends CustomError {
  readonly details: Record<string, string[] | undefined>

  constructor(
    details: Record<string, string[] | undefined>,
    message = t('common.validation_failed'),
  ) {
    super(message, 422)
    this.name = 'ValidationError'
    this.details = details
  }
}

/** Error body: { error, details? }. Mount last. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof z.ZodError) {
    res.status(422).json({
      error: t('common.validation_failed'),
      details: z.flattenError(err).fieldErrors,
    })

    return
  }

  if (err instanceof ValidationError) {
    res.status(err.statusCode).json({
      error: err.message,
      details: err.details,
    })

    return
  }

  if (err instanceof CustomError) {
    res.status(err.statusCode).json({ error: err.message })

    return
  }

  console.error('Unhandled request error', {
    name: err instanceof Error ? err.name : 'UnknownError',
    code: typeof err === 'object' && err && 'code' in err ? String(err.code) : undefined,
  })

  res.status(500).json({
    error: t('common.internal_server_error'),
  })
}
