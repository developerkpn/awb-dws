import { t } from '@awb/i18n'
import type { WeighingCorrection, WeighingCorrectionField } from '@awb/contracts'
import { DetailCard } from '@/components/DetailPage'
import { History } from '@/ui/icons'

const FIELD_LABEL: Record<WeighingCorrectionField, string> = {
  reportDate: t('common.report_date'),
  deliveryNote: t('common.delivery_note_2'),
  ticketRemark: t('weighbridge.remark_for_ticket'),
  reportRemark: t('weighbridge.remark_for_report'),
  sealNumber: t('weighbridge.seal'),
  additionalInfo: t('common.additional_info_2'),
}

/** Corrections after the second weight, newest first. */
export function CorrectionHistory({ corrections }: { corrections: WeighingCorrection[] }) {
  if (!corrections.length) return null

  return (
    <DetailCard
      flush
      title={t('weighbridge.corrections')}
      icon={<History className="size-4 text-stone-400" />}
    >
      <ul className="divide-y divide-stone-100">
        {corrections.map((correction) => (
          <li key={correction.correctedAt} className="space-y-1.5 px-5 py-3 text-sm">
            <p className="text-stone-500">
              {new Date(correction.correctedAt).toLocaleString('en-GB')} ·{' '}
              <span className="text-stone-900">{correction.correctedBy}</span> ·{' '}
              <span className="font-medium text-stone-900">{correction.reason}</span>
            </p>
            <ul className="space-y-0.5">
              {correction.changes.map((change) => (
                <li key={change.field} className="text-stone-700">
                  {FIELD_LABEL[change.field]}:{' '}
                  <span className="text-stone-400 line-through">{change.before ?? '—'}</span>{' '}
                  <span className="font-medium text-stone-900">{change.after ?? '—'}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </DetailCard>
  )
}
