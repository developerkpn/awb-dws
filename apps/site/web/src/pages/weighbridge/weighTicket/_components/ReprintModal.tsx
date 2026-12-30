import { t } from '@awb/i18n'
import { useState } from 'react'
import { ticketReprintReasons, type TicketReprintReason } from '@awb/contracts'
import { Button } from '@/ui/Button'
import { Field, FormError, Select } from '@/ui/Field'
import { Modal } from '@/ui/Modal'

/** Every copy after the first is printed with one of the reprint reasons. */
export function ReprintModal({
  copyNumber,
  isPrinting,
  error,
  onClose,
  onPrint,
}: {
  copyNumber: number
  isPrinting: boolean
  error: string | null
  onClose: () => void
  onPrint: (reason: TicketReprintReason) => void
}) {
  const [reason, setReason] = useState<TicketReprintReason | ''>('')

  return (
    <Modal
      title={t('weighbridge.print_copy', {
        copy: String(copyNumber).padStart(2, '0'),
      })}
      size="md"
      onClose={onClose}
    >
      <div className="space-y-4 text-sm">
        <p className="text-stone-700">{t('weighbridge.this_ticket_was_printed_before')}</p>
        <Field label={t('common.reason')} required>
          <Select
            autoFocus
            value={reason}
            onChange={(event) => setReason(event.target.value as TicketReprintReason)}
          >
            <option value="">{t('weighbridge.pick_a_reason')}</option>
            {ticketReprintReasons.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!reason}
            isLoading={isPrinting}
            onClick={() => reason && onPrint(reason)}
          >
            {t('common.print')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
