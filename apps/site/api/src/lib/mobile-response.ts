import type { Response } from 'express'
import { CustomError } from '@awb/server-core'
import { z } from 'zod'
import { env } from '../config/env'
import { PLANT_UTC_OFFSET_MS, reportDayOf } from './plant-time'

/** HTTP error formatted for mobile/operator clients expecting `{ success: false, message, errors? }`. */
export class MobileApiError extends CustomError {
  readonly errors?: Record<string, string[]>
  readonly extra?: Record<string, unknown>

  constructor(
    message: string,
    statusCode = 422,
    errors?: Record<string, string[]>,
    extra?: Record<string, unknown>,
  ) {
    super(message, statusCode)
    this.name = 'MobileApiError'
    this.errors = errors
    this.extra = extra
  }
}

export function sendMobileError(
  res: Response,
  statusCode: number,
  message: string,
  errors?: Record<string, string[]>,
  extra?: Record<string, unknown>,
): void {
  const body: Record<string, unknown> = {
    success: false,
    message,
  }

  if (errors && Object.keys(errors).length > 0) {
    body.errors = errors
  }

  if (extra) {
    Object.assign(body, extra)
  }

  res.status(statusCode).json(body)
}

export function parseZodForMobile<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)

  if (!result.success) {
    const fieldErrors = z.flattenError(result.error).fieldErrors as Record<
      string,
      string[] | undefined
    >

    const normalized: Record<string, string[]> = {}
    let firstMessage = 'Validation failed'

    for (const [key, messages] of Object.entries(fieldErrors)) {
      if (messages && messages.length > 0) {
        normalized[key] = messages

        if (firstMessage === 'Validation failed') {
          firstMessage = messages[0]!
        }
      }
    }

    if (firstMessage === 'Validation failed' && result.error.issues[0]?.message) {
      firstMessage = result.error.issues[0].message
    }

    throw new MobileApiError(firstMessage, 422, normalized)
  }

  return result.data
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || !raw.trim()) {
    return fallback
  }

  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** Formats a Date as YYYY-MM-DD in WIB (Asia/Jakarta, UTC+7). */
export function toWibDateString(date: Date = new Date()): string {
  const wib = new Date(date.getTime() + PLANT_UTC_OFFSET_MS)

  return wib.toISOString().slice(0, 10)
}

/** Formats a Date as `YYYY-MM-DD HH:mm` in WIB (Asia/Jakarta, UTC+7). */
export function toWibDateTimeString(date: Date | null | undefined): string {
  if (!date) {
    return ''
  }

  const wib = new Date(date.getTime() + PLANT_UTC_OFFSET_MS)

  return `${wib.toISOString().slice(0, 10)} ${wib.toISOString().slice(11, 16)}`
}

/** Converts a WIB calendar date string `YYYY-MM-DD` to its UTC start and end instants. */
export function wibDayRangeUtc(dateStr?: string): { start: Date; end: Date; date: string } {
  const resolved = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : toWibDateString()
  const start = new Date(`${resolved}T00:00:00.000+07:00`)
  const end = new Date(`${resolved}T23:59:59.999+07:00`)

  return {
    start,
    end,
    date: resolved,
  }
}

/** Today's report day, the same helper the weighbridge uses (SITE_REPORT_DAY_START, WIB). */
export function currentMillReportDate(): string {
  return reportDayOf(new Date())
}

export function millReportRangeUtc(
  dateFrom?: string,
  dateTo?: string,
  cutoffHour?: number,
): { start: Date; end: Date; dateFrom: string; dateTo: string } {
  const fallbackDate = currentMillReportDate()
  const resolvedFrom = dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom) ? dateFrom : fallbackDate
  const resolvedTo = dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo) ? dateTo : resolvedFrom

  const cutoff =
    cutoffHour === undefined
      ? env.SITE_REPORT_DAY_START
      : `${String(cutoffHour).padStart(2, '0')}:00`

  const start = new Date(`${resolvedFrom}T${cutoff}:00.000+07:00`)
  const endBase = new Date(`${resolvedTo}T${cutoff}:00.000+07:00`)
  const end = new Date(endBase.getTime() + 24 * 60 * 60 * 1000 - 1)

  return {
    start,
    end,
    dateFrom: resolvedFrom,
    dateTo: resolvedTo,
  }
}
