import { t } from '@awb/i18n'
import { Badge } from '@/ui/Badge'
import { STATUS_TONE } from '@/utils/status'
import type { StatusBadgeProps } from '@/types/driverRequest'

export function StatusBadge({ status, requester = false }: StatusBadgeProps) {
  if (status === 'REJECTED')
    return <Badge variant={STATUS_TONE.stopped}>{t('driver_request.needs_revision')}</Badge>

  if (requester)
    return status === 'SENT_TO_PLANT' ? (
      <Badge variant={STATUS_TONE.done}>{t('driver_request.ready_to_use')}</Badge>
    ) : (
      <Badge variant={STATUS_TONE.waiting}>{t('driver_request.in_review')}</Badge>
    )

  switch (status) {
    case 'APPROVED':
      return (
        <Badge variant={STATUS_TONE.waiting}>
          {t('driver_request.approved_waiting_for_sap_2')}
        </Badge>
      )
    case 'SENT_TO_PLANT':
      return <Badge variant={STATUS_TONE.done}>{t('driver_request.sent_to_plant')}</Badge>
    default:
      return <Badge variant={STATUS_TONE.waiting}>{t('driver_request.pending_review')}</Badge>
  }
}
