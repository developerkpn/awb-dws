import { t } from '@awb/i18n'
import { rich } from '@awb/ui'
import { useState } from 'react'
import type { WeighingQueueItem } from '@awb/contracts'
import { useCancelWeighing } from '@/hooks/weighbridge'
import { Button } from '@/ui/Button'
import { Field, FormError, Textarea } from '@/ui/Field'
import { Ban } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { getErrorMessage } from '@/utils/errorHandler'

/** Batal from the list, admin only: the truck leaves before its second weight; the reason is required. */
export function CancelTruckButton({
  row,
  onCancelled,
}: {
  row: WeighingQueueItem
  onCancelled: (message: string) => void
}) {
  const cancel = useCancelWeighing(row.registrationId)
  const [isOpen, setIsOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setError(null)

    if (reason.trim().length < 3) {
      setError(t('weighbridge.enter_why_the_truck'))

      return
    }

    try {
      const cancelled = await cancel.mutateAsync(reason.trim())

      setIsOpen(false)

      onCancelled(
        [
          cancelled.weighingNumber
            ? t('weighbridge.weighing_cancelled', {
                plateNumber: row.plateNumber,
                number: cancelled.weighingNumber,
              })
            : t('weighbridge.registration_cancelled', {
                plateNumber: row.plateNumber,
                number: cancelled.registrationNumber,
              }),
          cancelled.needsLaneCheck && t('weighbridge.could_not_be_freed'),
        ]
          .filter(Boolean)
          .join(' '),
      )
    } catch (failure) {
      setError(getErrorMessage(failure, t('weighbridge.unable_to_cancel_the_truck')))
    }
  }

  // The pop-up sits inside a clickable, right-aligned table cell: no click in it may open the weighing
  // form, and its text wraps and aligns as in any other pop-up.
  return (
    <span className="text-left whitespace-normal" onClick={(event) => event.stopPropagation()}>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        icon={<Ban className="size-4" />}
        className="text-red-700 hover:bg-red-50"
        onClick={() => {
          setError(null)
          setReason('')
          setIsOpen(true)
        }}
      >
        {t('common.cancel')}
      </Button>
      {isOpen && (
        <Modal title={t('weighbridge.cancel_truck')} size="md" onClose={() => setIsOpen(false)}>
          <div className="space-y-4 text-sm">
            <p className="text-stone-700">
              {rich(
                row.firstWeightKg
                  ? 'weighbridge.cancel_after_first_weight'
                  : 'weighbridge.cancel_before_weighing',
                {
                  plate: <span className="font-semibold">{row.plateNumber}</span>,
                  number: <span className="font-mono">{row.registrationNumber}</span>,
                },
              )}
            </p>
            <Field label={t('common.reason')} required>
              <Textarea
                rows={3}
                maxLength={500}
                autoFocus
                placeholder={t('weighbridge.e_g_langsir_pk_cargo')}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setIsOpen(false)}>
                {t('weighbridge.keep_truck')}
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={cancel.isPending}
                onClick={() => void confirm()}
              >
                {t('weighbridge.cancel_truck')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </span>
  )
}
