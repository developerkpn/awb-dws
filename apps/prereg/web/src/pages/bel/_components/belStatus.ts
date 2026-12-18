import type { BelStatusBadgeMap } from '@/types/bel'
import { STATUS_TONE } from '@/utils/status'

export const BEL_STATUS_BADGE: BelStatusBadgeMap = {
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
    variant: STATUS_TONE.done,
  },
  REJECTED: {
    label: 'Rejected',
    variant: STATUS_TONE.stopped,
  },
  PARTIAL: {
    label: 'Partly approved',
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
