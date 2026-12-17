import type { JulLineBadgeMap, JulRequestBadgeMap } from '@/types/jul'

export const JUL_REQUEST_BADGE: JulRequestBadgeMap = {
  DRAFT: {
    label: 'Draft',
    variant: 'default',
  },
  SUBMITTED: {
    label: 'Waiting for approval',
    variant: 'info',
  },
  PROCESSING: {
    label: 'Creating loading notes',
    variant: 'info',
  },
  COMPLETED: {
    label: 'Ready',
    variant: 'active',
  },
  PARTIAL: {
    label: 'Partly ready',
    variant: 'warning',
  },
  CANCELLED: {
    label: 'Cancelled',
    variant: 'inactive',
  },
  EXPIRED: {
    label: 'Expired',
    variant: 'inactive',
  },
}

export const JUL_LINE_BADGE: JulLineBadgeMap = {
  DRAFT: {
    label: 'Draft',
    variant: 'default',
  },
  SUBMITTED: {
    label: 'Waiting for approval',
    variant: 'info',
  },
  APPROVED: {
    label: 'Approved',
    variant: 'info',
  },
  SAP_PENDING: {
    label: 'Creating loading note',
    variant: 'info',
  },
  SAP_UNKNOWN: {
    label: 'Checking SAP',
    variant: 'warning',
  },
  SAP_RETRY: {
    label: 'SAP retry needed',
    variant: 'warning',
  },
  SAP_FAILED: {
    label: 'SAP failed',
    variant: 'danger',
  },
  COMPLETED: {
    label: 'Loading note ready',
    variant: 'active',
  },
  CANCELLED: {
    label: 'Cancelled',
    variant: 'inactive',
  },
  EXPIRED: {
    label: 'Expired',
    variant: 'inactive',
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
