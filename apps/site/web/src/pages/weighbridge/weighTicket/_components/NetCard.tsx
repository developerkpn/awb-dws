import type { WeighingTicket } from '@awb/contracts'
import { DetailCard } from '@/components/DetailPage'
import { Scale } from '@/ui/icons'
import { formatDateTime } from '@/utils/date'
import { formatKg } from '@/utils/weighbridge'

function Line({
  label,
  hint,
  value,
  strong,
}: {
  label: string
  hint?: string | null
  value: string | null
  strong?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <div>
        <p className={strong ? 'font-semibold text-stone-900' : 'text-stone-700'}>{label}</p>
        {hint && <p className="text-xs text-stone-500">{hint}</p>}
      </div>
      <p
        className={`tabular-nums ${strong ? 'text-lg font-semibold text-stone-900' : 'text-stone-900'}`}
      >
        {formatKg(value)} kg
      </p>
    </div>
  )
}

/** How the net is reached: the two weights, received (their difference), deduction and NET; per DO when there are several. */
export function NetCard({ ticket }: { ticket: WeighingTicket }) {
  const { weights } = ticket
  const unloads = Number(weights.firstWeightKg) >= Number(weights.secondWeightKg ?? 0)

  return (
    <DetailCard title="Net" icon={<Scale className="size-4 text-stone-400" />}>
      <div className="divide-y divide-stone-100 text-sm">
        <Line
          label="WB IN"
          hint={formatDateTime(weights.firstWeighedAt)}
          value={weights.firstWeightKg}
        />
        <Line
          label="WB OUT"
          hint={formatDateTime(weights.secondWeighedAt)}
          value={weights.secondWeightKg}
        />
        <Line
          label="Received"
          hint={unloads ? 'WB IN − WB OUT' : 'WB OUT − WB IN'}
          value={weights.receivedKg}
        />
        <Line label="Deduction" value={weights.deductionKg} />
        <Line label="NET" hint="Received − deduction" value={weights.netKg} strong />
      </div>

      {ticket.dos.length > 1 && (
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-stone-500">
              <th className="py-1.5 font-medium">DO</th>
              <th className="py-1.5 text-right font-medium">Received</th>
              <th className="py-1.5 text-right font-medium">Deduction</th>
              <th className="py-1.5 text-right font-medium">NET</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {ticket.dos.map((line) => (
              <tr key={line.doNumber}>
                <td className="py-1.5 font-mono">{line.doNumber}</td>
                <td className="py-1.5 text-right tabular-nums">{formatKg(line.receivedKg)} kg</td>
                <td className="py-1.5 text-right tabular-nums">{formatKg(line.deductedKg)} kg</td>
                <td className="py-1.5 text-right font-semibold tabular-nums">
                  {formatKg(line.netKg)} kg
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </DetailCard>
  )
}
