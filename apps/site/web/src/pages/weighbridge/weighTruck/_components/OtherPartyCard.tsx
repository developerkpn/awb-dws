import { t } from '@awb/i18n'
import type { WeighingForm } from '@awb/contracts'
import { Scale } from '@/ui/icons'
import { formatKg } from '@/utils/weighbridge'
import { DetailCard, DetailInfo } from '@/components/DetailPage'
import { formatTimestamp } from '@/utils/date'

export function OtherPartyCard({ data }: { data: WeighingForm }) {
  const party = data.otherParty

  return (
    <DetailCard
      title={t('weighbridge.other_party_ticket')}
      icon={<Scale className="size-4 text-stone-400" />}
    >
      {party ? (
        <dl className="grid grid-cols-3 gap-x-4 gap-y-3">
          <DetailInfo label={t('weighbridge.gross')} value={`${formatKg(party.grossKg)} kg`} />
          <DetailInfo label={t('weighbridge.tare')} value={`${formatKg(party.tareKg)} kg`} />
          {Number(party.deductionKg) > 0 && (
            <DetailInfo label={t('common.deduction')} value={`${formatKg(party.deductionKg)} kg`} />
          )}
          <DetailInfo label={t('common.net')} value={`${formatKg(party.netKg)} kg`} />
          <DetailInfo
            label={t('common.weighed_at')}
            value={formatTimestamp(party.weighedAt)}
            className="col-span-2"
          />
          <DetailInfo label={t('weighbridge.wb_ref')} value={party.reference} mono />
        </dl>
      ) : (
        <p className="text-sm text-stone-500">{t('weighbridge.no_other_party_wb_slip')}</p>
      )}
    </DetailCard>
  )
}
