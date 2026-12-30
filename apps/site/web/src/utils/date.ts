export function formatDateTime(value: string | null) {
  if (!value) return '—'

  return new Date(value).toLocaleString('en-GB', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
}

/** "15/12/2026, 10:53:16": a weighing moment, to the second. */
export function formatTimestamp(value: string | null | undefined) {
  if (!value) return '—'

  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

export function startOfDay(date: string) {
  return date ? new Date(`${date}T00:00:00`).toISOString() : undefined
}

export function endOfDay(date: string) {
  return date ? new Date(`${date}T23:59:59.999`).toISOString() : undefined
}

/** "45 min", "2 h 14 min", "1 d 3 h". */
export function formatDuration(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000))

  if (minutes < 60) return t('common.duration_minutes', { minutes })

  const hours = Math.floor(minutes / 60)

  if (hours < 24)
    return t('common.duration_hours', {
      hours,
      minutes: minutes % 60,
    })

  return t('common.duration_days', {
    days: Math.floor(hours / 24),
    hours: hours % 24,
  })
}

/** Time only for today, otherwise day and month too. */
export function formatClock(value: string, now = Date.now()) {
  const date = new Date(value)
  const today = new Date(now).toDateString() === date.toDateString()

  return formatDate(date, {
    ...(today
      ? {}
      : {
          day: 'numeric',
          month: 'short',
        }),
    hour: '2-digit',
    minute: '2-digit',
  })
}

import { formatDate, t } from '@awb/i18n'
