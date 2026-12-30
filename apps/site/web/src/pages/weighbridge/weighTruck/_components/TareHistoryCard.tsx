import { formatDate, t } from '@awb/i18n'
import { useWatch } from 'react-hook-form'
import type { WeighingForm } from '@awb/contracts'
import { AlertTriangle, History } from '@/ui/icons'
import { formatKg } from '@/utils/weighbridge'
import type { WeighForm } from '@/types/weighbridge'
import { DetailCard } from '@/components/DetailPage'

/** The plate's last 5 tares and their range; a JUL truck's weigh-in must fall inside it. */
export function TareHistoryCard({ data, form }: { data: WeighingForm; form: WeighForm }) {
  const typed = useWatch({
    control: form.control,
    name: 'weightKg',
  })

  const history = data.tareHistory
  const minKg = history.range ? Number(history.range.minKg) : null
  const maxKg = history.range ? Number(history.range.maxKg) : null
  const tare = history.isChecked && typed ? Number(typed) : null
  const margin = Number(history.marginKg)

  const isOverTare =
    tare !== null && minKg !== null && maxKg !== null && (tare < minKg || tare > maxKg)

  return (
    <DetailCard
      flush
      title={t('weighbridge.tare_history')}
      icon={<History className="size-4 text-stone-400" />}
      action={
        minKg !== null &&
        maxKg !== null && (
          <span className="text-sm whitespace-nowrap text-stone-500">
            {t('weighbridge.range')}{' '}
            <span className="font-semibold text-stone-900 tabular-nums">
              {formatKg(minKg)} – {formatKg(maxKg)} kg
            </span>
          </span>
        )
      }
    >
      <p className="border-b border-stone-100 px-5 py-2.5 text-sm text-stone-600">
        {!history.range
          ? t('weighbridge.fewer_than_5_earlier_tares')
          : history.isChecked
            ? t('weighbridge.this_jul_truck_weighs', {
                margin: margin ? `, ± ${formatKg(margin)} kg` : '',
              })
            : t('weighbridge.only_a_jul_trucks_weigh')}
      </p>
      {isOverTare && (
        <p
          role="alert"
          className="flex items-start gap-2 border-b border-stone-100 bg-amber-50 px-5 py-2.5 text-sm text-amber-900"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {t('weighbridge.over_tare_kg_is_outside', {
            tare: formatKg(tare),
          })}
        </p>
      )}
      {history.records.length === 0 ? (
        <p className="px-5 py-4 text-sm text-stone-500">{t('weighbridge.no_earlier_tare')}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 px-5 py-3 text-sm">
          {history.records.map((record) => (
            <li
              key={record.weighingNumber}
              title={record.weighingNumber}
              className="flex items-baseline justify-between gap-2"
            >
              <span className="text-xs text-stone-500">
                {formatDate(new Date(record.weighedAt), {
                  day: '2-digit',
                  month: 'short',
                })}
              </span>
              <span className="font-semibold text-stone-900 tabular-nums">
                {formatKg(record.tareKg)} kg
              </span>
            </li>
          ))}
        </ul>
      )}
    </DetailCard>
  )
}
