import { t } from '@awb/i18n'

const HISTORY: Record<string, string> = {
  APPROVED: t('history.approved'),
  CANCELLED: t('history.cancelled'),
  COMPLETED: t('history.completed'),
  CREATED_DRAFT: t('history.created_draft'),
  EXPIRED: t('history.expired'),
  FAILED: t('history.failed'),
  REJECTED: t('history.rejected'),
  SAP_RECONCILED: t('history.sap_reconciled'),
  SUBMITTED: t('history.submitted'),
  UPDATED_DRAFT: t('history.updated_draft'),
}

/** What happened, in words; a code nobody named yet reads as "Some code". */
export function historyLabel(action: string) {
  const text = action.replaceAll('_', ' ').toLowerCase()

  return HISTORY[action] ?? text.charAt(0).toUpperCase() + text.slice(1)
}
