import { Badge } from '@/ui/Badge'
import { STATUS_TONE } from '@/utils/status'
import type { StatusBadgeProps } from '@/types/driverRequest'

export function StatusBadge({ status, requester = false }: StatusBadgeProps) {
  if (status === 'REJECTED') return <Badge variant={STATUS_TONE.stopped}>Needs revision</Badge>

  if (requester)
    return status === 'SENT_TO_PLANT' ? (
      <Badge variant={STATUS_TONE.done}>Ready to use</Badge>
    ) : (
      <Badge variant={STATUS_TONE.waiting}>In review</Badge>
    )

  switch (status) {
    case 'APPROVED':
      return <Badge variant={STATUS_TONE.waiting}>Approved · waiting for SAP</Badge>
    case 'SENT_TO_PLANT':
      return <Badge variant={STATUS_TONE.done}>Sent to plant</Badge>
    default:
      return <Badge variant={STATUS_TONE.waiting}>Pending review</Badge>
  }
}
