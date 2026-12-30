import { formatDate, t } from '@awb/i18n'
import type { JulLineBadgeMap, JulRequestBadgeMap } from '@/types/jul'
import { STATUS_TONE } from '@/utils/status'

export const JUL_REQUEST_BADGE: JulRequestBadgeMap = {
  DRAFT: {
    label: t('common.draft'),
    variant: STATUS_TONE.idle,
  },
  SUBMITTED: {
    label: t('common.waiting_for_approval'),
    variant: STATUS_TONE.waiting,
  },
  PROCESSING: {
    label: t('jul.creating_loading_notes'),
    variant: STATUS_TONE.waiting,
  },
  COMPLETED: {
    label: t('jul.ready'),
    variant: STATUS_TONE.done,
  },
  PARTIAL: {
    label: t('jul.partly_ready'),
    variant: STATUS_TONE.waiting,
  },
  CANCELLED: {
    label: t('common.cancelled'),
    variant: STATUS_TONE.stopped,
  },
  EXPIRED: {
    label: t('common.expired'),
    variant: STATUS_TONE.stopped,
  },
}

export const JUL_LINE_BADGE: JulLineBadgeMap = {
  DRAFT: {
    label: t('common.draft'),
    variant: STATUS_TONE.idle,
  },
  SUBMITTED: {
    label: t('common.waiting_for_approval'),
    variant: STATUS_TONE.waiting,
  },
  APPROVED: {
    label: t('common.approved'),
    variant: STATUS_TONE.waiting,
  },
  SAP_PENDING: {
    label: t('common.creating_loading_note'),
    variant: STATUS_TONE.waiting,
  },
  SAP_UNKNOWN: {
    label: t('common.checking_sap'),
    variant: STATUS_TONE.waiting,
  },
  SAP_RETRY: {
    label: t('common.sap_retry_needed'),
    variant: STATUS_TONE.waiting,
  },
  SAP_FAILED: {
    label: t('jul.sap_failed'),
    variant: STATUS_TONE.stopped,
  },
  COMPLETED: {
    label: t('common.loading_note_ready'),
    variant: STATUS_TONE.done,
  },
  CANCELLED: {
    label: t('common.cancelled'),
    variant: STATUS_TONE.stopped,
  },
  EXPIRED: {
    label: t('common.expired'),
    variant: STATUS_TONE.stopped,
  },
}

/** Lines that no loading note has reached yet; cancelling releases their quantity. */
export const OPEN_LINE_STATUSES = ['DRAFT', 'SUBMITTED', 'SAP_RETRY', 'SAP_FAILED']

export function dateTimeText(value: string) {
  return formatDate(new Date(value), {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

/** 2026-12-18 → 18 Dec 2026 */
export function dateText(value: string | null | undefined) {
  if (!value) return '—'

  return formatDate(new Date(value + 'T00:00:00Z'), {
    timeZone: 'UTC',
    dateStyle: 'medium',
  })
}
