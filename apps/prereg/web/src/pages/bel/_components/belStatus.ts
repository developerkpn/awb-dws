import { t } from '@awb/i18n'
import type { BelStatusBadgeMap } from '@/types/bel'
import { STATUS_TONE } from '@/utils/status'

export const BEL_STATUS_BADGE: BelStatusBadgeMap = {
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
    variant: STATUS_TONE.done,
  },
  REJECTED: {
    label: t('common.rejected'),
    variant: STATUS_TONE.stopped,
  },
  PARTIAL: {
    label: t('common.partly_approved'),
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
