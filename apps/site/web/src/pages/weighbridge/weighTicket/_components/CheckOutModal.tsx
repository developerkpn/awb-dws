import { t } from '@awb/i18n'
import type { WeighingTicket } from '@awb/contracts'
import { Button } from '@/ui/Button'
import { FormError } from '@/ui/Field'
import { LogOut } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { formatKg } from '@/utils/weighbridge'

/** Check out cannot be undone, so the net is confirmed first; Cancel has the focus. */
export function CheckOutModal({
  ticket,
  isCheckingOut,
  error,
  onClose,
  onCheckOut,
}: {
  ticket: WeighingTicket
  isCheckingOut: boolean
  error: string | null
  onClose: () => void
  onCheckOut: () => void
}) {
  const { firstWeightKg, secondWeightKg, deductionKg, netKg } = ticket.weights

  const rows = [
    [t('weighbridge.wb_in'), firstWeightKg],
    [t('weighbridge.wb_out'), secondWeightKg],
    [t('common.deduction'), deductionKg],
  ] as const

  const close = () => {
    if (!isCheckingOut) onClose()
  }

  return (
    <Modal
      title={t('weighbridge.check_out', { plateNumber: ticket.plateNumber })}
      size="sm"
      onClose={close}
    >
      <div className="space-y-4 text-sm">
        <p className="font-mono text-stone-600">
          {ticket.registrationNumber} · {ticket.weighingNumber}
        </p>
        <dl className="space-y-1.5 rounded-lg bg-stone-50 p-4 ring-1 ring-stone-200">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between text-stone-700">
              <dt>{label}</dt>
              <dd className="tabular-nums">{formatKg(value)} kg</dd>
            </div>
          ))}
          <div className="flex justify-between border-t border-stone-200 pt-1.5 font-semibold text-stone-900">
            <dt>{t('common.net')}</dt>
            <dd className="tabular-nums">{formatKg(netKg)} kg</dd>
          </div>
        </dl>
        <p className="text-stone-700">{t('weighbridge.the_trip_is_completed')}</p>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            autoFocus
            disabled={isCheckingOut}
            onClick={close}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            isLoading={isCheckingOut}
            icon={<LogOut className="size-4" />}
            onClick={onCheckOut}
          >
            {t('common.check_out')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
