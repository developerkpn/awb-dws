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
      title="Tare history"
      icon={<History className="size-4 text-stone-400" />}
      action={
        minKg !== null &&
        maxKg !== null && (
          <span className="text-sm whitespace-nowrap text-stone-500">
            Range{' '}
            <span className="font-semibold text-stone-900 tabular-nums">
              {formatKg(minKg)} – {formatKg(maxKg)} kg
            </span>
          </span>
        )
      }
    >
      <p className="border-b border-stone-100 px-5 py-2.5 text-sm text-stone-600">
        {!history.range
          ? 'Fewer than 5 earlier tares: this trip’s tare is not checked, only recorded.'
          : history.isChecked
            ? `This JUL truck weighs in empty: its tare must lie between the lowest and highest of its last 5 tares${margin ? `, ± ${formatKg(margin)} kg` : ''}.`
            : 'Only a JUL truck’s weigh-in is checked against this range.'}
      </p>
      {isOverTare && (
        <p
          role="alert"
          className="flex items-start gap-2 border-b border-stone-100 bg-amber-50 px-5 py-2.5 text-sm text-amber-900"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          Over tare: {formatKg(tare)} kg is outside the range. Saving holds the truck until a
          manager decides in the manager app.
        </p>
      )}
      {history.records.length === 0 ? (
        <p className="px-5 py-4 text-sm text-stone-500">No earlier tare for this plate.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 px-5 py-3 text-sm">
          {history.records.map((record) => (
            <li
              key={record.weighingNumber}
              title={record.weighingNumber}
              className="flex items-baseline justify-between gap-2"
            >
              <span className="text-xs text-stone-500">
                {new Date(record.weighedAt).toLocaleDateString('en-GB', {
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
