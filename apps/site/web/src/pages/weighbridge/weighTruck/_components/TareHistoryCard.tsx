import { useWatch } from 'react-hook-form'
import type { WeighingForm } from '@awb/contracts'
import { AlertTriangle, History } from '@/ui/icons'
import { formatKg } from '@/utils/weighbridge'
import type { WeighForm } from '@/types/weighbridge'
import { DetailCard } from '@/components/DetailPage'

/** The last completed tares of this plate, to check the tare of this trip against. */
export function TareHistoryCard({ data, form }: { data: WeighingForm; form: WeighForm }) {
  const typed = useWatch({
    control: form.control,
    name: 'weightKg',
  })

  const history = data.tareHistory
  const first = Number(data.weighing?.firstWeightKg ?? 0)
  const second = Number(typed || 0)
  const tare = data.step === 'SECOND' && first && second ? Math.min(first, second) : null
  const average = history.averageKg ? Number(history.averageKg) : null
  const difference = tare !== null && average !== null ? tare - average : null
  const minKg = history.range?.minKg ? Number(history.range.minKg) : null
  const maxKg = history.range?.maxKg ? Number(history.range.maxKg) : null

  const isOverTare =
    tare !== null && ((minKg !== null && tare < minKg) || (maxKg !== null && tare > maxKg))

  return (
    <DetailCard
      flush
      title="Tare history"
      icon={<History className="size-4 text-stone-400" />}
      action={
        average !== null && (
          <span className="text-sm whitespace-nowrap text-stone-500">
            Average <span className="font-semibold text-stone-900">{formatKg(average)} kg</span>
          </span>
        )
      }
    >
      {history.range && (
        <p className="border-b border-stone-100 px-5 py-2.5 text-sm text-stone-600">
          Tare range of this truck:{' '}
          <span className="font-semibold text-stone-900 tabular-nums">
            {minKg !== null ? `${formatKg(minKg)} kg` : '—'} –{' '}
            {maxKg !== null ? `${formatKg(maxKg)} kg` : '—'}
          </span>
        </p>
      )}
      {isOverTare && (
        <p
          role="alert"
          className="flex items-start gap-2 border-b border-stone-100 bg-amber-50 px-5 py-2.5 text-sm text-amber-900"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          Over tare: this trip&apos;s tare {formatKg(tare)} kg is outside the truck&apos;s range.
          The weighing is saved and marked over tare.
        </p>
      )}
      {history.records.length === 0 ? (
        <p className="px-5 py-4 text-sm text-stone-500">No earlier tare for this plate.</p>
      ) : (
        <div className="px-5 py-3">
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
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
          {difference !== null && (
            <p className="mt-3 text-sm text-stone-600">
              This trip&apos;s tare {formatKg(tare)} kg is{' '}
              <span className="font-semibold text-stone-900 tabular-nums">
                {difference >= 0 ? '+' : '−'}
                {formatKg(Math.abs(difference))} kg
              </span>{' '}
              against the average.
            </p>
          )}
        </div>
      )}
    </DetailCard>
  )
}
