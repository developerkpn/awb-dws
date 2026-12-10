import type { WeighingCorrection, WeighingCorrectionField } from '@awb/contracts'

const FIELD_LABEL: Record<WeighingCorrectionField, string> = {
  reportDate: 'Report Date',
  deliveryNote: 'Delivery Note',
  ticketRemark: 'Remark for Ticket',
  reportRemark: 'Remark for Report',
  sealNumber: 'Seal',
  additionalInfo: 'Additional Info',
}

/** Corrections after the second weight, newest first. */
export function CorrectionHistory({ corrections }: { corrections: WeighingCorrection[] }) {
  if (!corrections.length) return null

  return (
    <section className="rounded-2xl border border-stone-200 bg-white">
      <h2 className="border-b border-stone-100 px-5 py-3 text-sm font-semibold text-stone-900">
        Corrections
      </h2>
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
    </section>
  )
}
