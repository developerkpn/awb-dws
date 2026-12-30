import type { WeighingForm } from '@awb/contracts'
import { Scale } from '@/ui/icons'
import { formatKg } from '@/utils/weighbridge'
import { DetailCard, DetailInfo } from '@/components/DetailPage'
import { formatTimestamp } from '@/utils/date'

export function OtherPartyCard({ data }: { data: WeighingForm }) {
  const party = data.otherParty

  return (
    <DetailCard title="Other party ticket" icon={<Scale className="size-4 text-stone-400" />}>
      {party ? (
        <dl className="grid grid-cols-3 gap-x-4 gap-y-3">
          <DetailInfo label="Gross" value={`${formatKg(party.grossKg)} kg`} />
          <DetailInfo label="Tare" value={`${formatKg(party.tareKg)} kg`} />
          {Number(party.deductionKg) > 0 && (
            <DetailInfo label="Deduction" value={`${formatKg(party.deductionKg)} kg`} />
          )}
          <DetailInfo label="Net" value={`${formatKg(party.netKg)} kg`} />
          <DetailInfo
            label="Weighed at"
            value={formatTimestamp(party.weighedAt)}
            className="col-span-2"
          />
          <DetailInfo label="WB (Ref)" value={party.reference} mono />
        </dl>
      ) : (
        <p className="text-sm text-stone-500">No Other Party WB Slip.</p>
      )}
    </DetailCard>
  )
}
