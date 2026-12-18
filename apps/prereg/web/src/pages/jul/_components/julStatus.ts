import type { JulLineBadgeMap, JulRequestBadgeMap } from '@/types/jul'
import { STATUS_TONE } from '@/utils/status'

export const JUL_REQUEST_BADGE: JulRequestBadgeMap = {
  DRAFT: {
    label: 'Draft',
    variant: STATUS_TONE.idle,
  },
  SUBMITTED: {
    label: 'Waiting for approval',
    variant: STATUS_TONE.waiting,
  },
  PROCESSING: {
    label: 'Creating loading notes',
    variant: STATUS_TONE.waiting,
  },
  COMPLETED: {
    label: 'Ready',
    variant: STATUS_TONE.done,
  },
  PARTIAL: {
    label: 'Partly ready',
    variant: STATUS_TONE.waiting,
  },
  CANCELLED: {
    label: 'Cancelled',
    variant: STATUS_TONE.stopped,
  },
  EXPIRED: {
    label: 'Expired',
    variant: STATUS_TONE.stopped,
  },
}

export const JUL_LINE_BADGE: JulLineBadgeMap = {
  DRAFT: {
    label: 'Draft',
    variant: STATUS_TONE.idle,
  },
  SUBMITTED: {
    label: 'Waiting for approval',
    variant: STATUS_TONE.waiting,
  },
  APPROVED: {
    label: 'Approved',
    variant: STATUS_TONE.waiting,
  },
  SAP_PENDING: {
    label: 'Creating loading note',
    variant: STATUS_TONE.waiting,
  },
  SAP_UNKNOWN: {
    label: 'Checking SAP',
    variant: STATUS_TONE.waiting,
  },
  SAP_RETRY: {
    label: 'SAP retry needed',
    variant: STATUS_TONE.waiting,
  },
  SAP_FAILED: {
    label: 'SAP failed',
    variant: STATUS_TONE.stopped,
  },
  COMPLETED: {
    label: 'Loading note ready',
    variant: STATUS_TONE.done,
  },
  CANCELLED: {
    label: 'Cancelled',
    variant: STATUS_TONE.stopped,
  },
  EXPIRED: {
    label: 'Expired',
    variant: STATUS_TONE.stopped,
  },
}

/** Lines that no loading note has reached yet; cancelling releases their quantity. */
export const OPEN_LINE_STATUSES = ['DRAFT', 'SUBMITTED', 'SAP_RETRY', 'SAP_FAILED']

/** DRAFT_UPDATED → Draft updated */
export function historyLabel(action: string) {
  const text = action.replaceAll('_', ' ').toLowerCase()

  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function dateTimeText(value: string) {
  return new Date(value).toLocaleString('en-GB', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

/** 2026-12-18 → 18 Dec 2026 */
export function dateText(value: string | null | undefined) {
  if (!value) return '—'

  return new Date(value + 'T00:00:00Z').toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    dateStyle: 'medium',
  })
}
