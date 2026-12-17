import type { BelStatusBadgeMap } from '@/types/bel'

export const BEL_STATUS_BADGE: BelStatusBadgeMap = {
  DRAFT: {
    label: 'Draft',
    variant: 'default',
  },
  SUBMITTED: {
    label: 'Submitted',
    variant: 'info',
  },
  APPROVED: {
    label: 'Approved',
    variant: 'active',
  },
  REJECTED: {
    label: 'Rejected',
    variant: 'danger',
  },
  PARTIAL: {
    label: 'Partial',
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
