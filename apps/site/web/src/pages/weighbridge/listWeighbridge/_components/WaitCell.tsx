import { t } from '@awb/i18n'
import { formatClock, formatDuration } from '@/utils/date'
import type { QueueCellProps } from '@/types/weighbridge'

/** How long the truck has waited for this step: since registration, or since its first weight. */
export function WaitCell({ row, now }: QueueCellProps) {
  const since = row.step === 'SECOND' && row.firstWeighedAt ? row.firstWeighedAt : row.registeredAt

  return (
    <div>
      <p className="font-semibold text-stone-900 tabular-nums">
        {formatDuration(now - new Date(since).getTime())}
      </p>
      <p className="mt-0.5 text-xs whitespace-nowrap text-stone-500">
        {since === row.registeredAt ? t('weighbridge.entered') : t('weighbridge.weighed_in')}{' '}
        {formatClock(since, now)}
      </p>
    </div>
  )
}
