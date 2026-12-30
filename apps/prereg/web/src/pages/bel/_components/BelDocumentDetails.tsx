import { t } from '@awb/i18n'
import type { BelPoItemChoice } from '@awb/contracts'
import { quantityUnits, unitsText } from '@/utils/quantity'

export default function BelDocumentDetails({
  choice,
  allocated = 0n,
  editableBonus = 0n,
}: {
  choice: BelPoItemChoice
  allocated?: bigint
  editableBonus?: bigint
}) {
  const effectiveAvailable = quantityUnits(choice.availableQuantity) + editableBonus
  const remainingAfterAllocations = effectiveAvailable - allocated

  const fields = [
    [t('bel.po_number_item'), `PO ${choice.poNumber} / ${choice.poItem}`],
    [t('common.material'), choice.material],
    [t('common.description'), choice.description],
    [
      t('bel.ordered_quantity'),
      `${unitsText(quantityUnits(choice.orderedQuantity))} ${choice.uom}`,
    ],
    [
      t('bel.sap_gr_quantity'),
      `${unitsText(quantityUnits(choice.sapReceivedQuantity))} ${choice.uom}`,
    ],
    [
      t('bel.reserved_in_web'),
      `${unitsText(quantityUnits(choice.reservedQuantity))} ${choice.uom}`,
    ],
    [
      t('bel.remaining_po_quota'),
      `${unitsText(effectiveAvailable > 0n ? effectiveAvailable : 0n)} ${choice.uom}`,
    ],
    [t('common.plant'), `${choice.sapPlant} · ${choice.plantName}`],
  ]

  return (
    <div className="space-y-3 pt-2">
      <dl className="grid gap-4 text-sm sm:grid-cols-4">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-stone-500">{label}</dt>
            <dd className="mt-1 font-medium break-words text-stone-900">{value}</dd>
          </div>
        ))}
      </dl>
      <p
        className={
          remainingAfterAllocations < 0n ? 'text-sm text-rose-700' : 'text-sm text-stone-600'
        }
      >
        {t('bel.remaining_po_quota_after_these')}{' '}
        <span className="font-semibold">
          {unitsText(remainingAfterAllocations)} {choice.uom}
        </span>
      </p>
    </div>
  )
}
