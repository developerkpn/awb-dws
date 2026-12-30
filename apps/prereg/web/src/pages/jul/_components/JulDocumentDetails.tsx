import { t } from '@awb/i18n'
import { Badge } from '@/ui'
import type { JulDocumentDetailsProps } from '@/types/jul'
import { today } from '@/utils/date'
import { formatQuantityInput, quantityUnits, unitsText } from '@/utils/quantity'

export function JulDocumentDetails({ document, allocated }: JulDocumentDetailsProps) {
  const quantity = (value: string) => `${formatQuantityInput(value)} ${document.uom}`
  const available = quantityUnits(document.availableQuantity)
  const used = allocated.reduce((sum, value) => sum + quantityUnits(value || '0'), 0n)
  const remaining = available - used
  const percent = available > 0n ? Math.min(100, Number((used * 100n) / available)) : 0

  const figures = [
    [t('jul.contract_quantity'), quantity(document.contractQuantity)],
    [t('jul.open_in_sap'), quantity(document.sapOutstandingQuantity)],
    [t('jul.available_to_register'), quantity(document.availableQuantity)],
    [t('jul.in_this_registration'), `${unitsText(used)} ${document.uom}`],
  ]

  const more = [
    [t('common.material'), document.material],
    [t('common.company'), document.company],
    [t('jul.contract_document'), document.contractNumber],
    [t('jul.held_quantity'), quantity(document.heldQuantity)],
    [t('jul.unit_of_measure'), document.uom],
    [t('common.request_date'), today()],
    ...(document.buyerReference
      ? [
          [t('jul.reference_do'), document.buyerReference],
          [t('common.buyer'), document.buyerName ?? '-'],
        ]
      : []),
    ...(document.stoNumber
      ? [
          [t('jul.sto_number'), document.stoNumber],
          [t('jul.trans_type'), document.transportType ?? '-'],
        ]
      : []),
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-base font-semibold text-stone-900">
            {document.referenceDocument}
          </p>
          <p className="text-sm text-stone-700">{document.description}</p>
          <p className="text-xs text-stone-500">
            {document.sapPlant} — {document.plantName} ·{' '}
            {[document.incoterm1, document.incoterm2].filter(Boolean).join('-')}
          </p>
        </div>
        <Badge variant={document.paid ? 'active' : 'danger'}>
          {document.paid ? t('jul.down_payment_ok') : t('jul.down_payment_insufficient')}
        </Badge>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-stone-500">{label}</dt>
            <dd className="mt-0.5 font-mono font-semibold text-stone-900">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="space-y-1.5">
        <div className="h-2 overflow-hidden rounded-full bg-stone-100">
          <div
            className={remaining < 0n ? 'h-2 bg-rose-500' : 'h-2 bg-brand-600'}
            style={{
              width: `${percent}%`,
            }}
          />
        </div>
        <p className={remaining < 0n ? 'text-sm text-rose-700' : 'text-sm text-stone-600'}>
          {remaining < 0n
            ? t('jul.over_the_available_quantity_by')
            : t('jul.left_after_these_trucks')}{' '}
          <span className="font-semibold">
            {unitsText(remaining < 0n ? -remaining : remaining)} {document.uom}
          </span>
        </p>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-stone-600 hover:text-stone-900">
          {t('jul.more_do_details')}
        </summary>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {more.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-stone-500">{label}</dt>
              <dd className="mt-0.5 font-medium break-words text-stone-900">{value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  )
}
