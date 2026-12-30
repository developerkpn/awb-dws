import { t } from '@awb/i18n'
import { poDoLabel } from '@/utils/registration'
import { formatKg } from '@/utils/weighbridge'
import type { QueueCellProps } from '@/types/weighbridge'

export function LoadCell({ row }: Pick<QueueCellProps, 'row'>) {
  const [first, ...rest] = row.dos

  if (!first) return <span className="text-stone-400">—</span>

  return (
    <div className="min-w-0">
      <p className="flex items-start gap-1.5">
        <span className="mt-px shrink-0 rounded bg-stone-100 px-1.5 py-px text-[11px] font-semibold text-stone-700">
          {first.transactionCode}
        </span>
        <span className="line-clamp-1 font-medium text-stone-900">
          {first.commodityName || first.commodityCode || t('common.no_commodity')}
        </span>
      </p>
      <p className="mt-0.5 line-clamp-1 text-xs text-stone-500">
        <span className="font-mono">{poDoLabel(first.doNumber, first.poNumber, first.poItem)}</span>
        {first.relationName && ` · ${first.relationName}`}
        {rest.length > 0 && ` · +${rest.length} PO/DO`}
      </p>
      {row.otherPartyNet && (
        <p className="mt-0.5 text-xs text-stone-500">
          {t('common.ticket_net_kg', {
            otherPartyNet: formatKg(row.otherPartyNet),
          })}
        </p>
      )}
    </div>
  )
}
