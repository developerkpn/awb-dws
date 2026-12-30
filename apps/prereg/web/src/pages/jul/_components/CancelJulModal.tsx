import { truckCount } from '@/utils/truckCount'
import { t } from '@awb/i18n'
import { useState } from 'react'
import { Button, Field, Input } from '@awb/ui'
import { Modal } from '@/ui'
import type { CancelJulModalProps } from '@/types/jul'

export function CancelJulModal({
  number,
  cancelled,
  kept,
  isPending,
  onConfirm,
  onClose,
}: CancelJulModalProps) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    if (reason.trim().length < 3) {
      setError(t('common.enter_a_reason_of_at'))

      return
    }

    setError(null)

    const failed = await onConfirm(reason.trim())

    if (failed) setError(failed)
    else onClose()
  }

  return (
    <Modal
      title={
        kept
          ? t('jul.cancel_the_remaining_trucks_of', { number })
          : t('common.cancel_with_number', { number })
      }
      onClose={onClose}
    >
      <div className="space-y-4">
        <p className="text-sm text-stone-600">
          {kept
            ? t('jul.cancel_some_trucks', {
                cancelled: truckCount(cancelled),
                kept: truckCount(kept),
              })
            : t('jul.cancel_all_trucks', {
                trucks: truckCount(cancelled),
              })}
        </p>
        <Field label={t('common.reason')} required error={error}>
          <Input
            aria-label={t('common.cancellation_reason')}
            placeholder={t('jul.why_are_these_trucks_cancelled')}
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {t('jul.keep_them')}
          </Button>
          <Button variant="danger" isLoading={isPending} onClick={() => void confirm()}>
            {kept
              ? t('jul.cancel', {
                  cancelled: truckCount(cancelled),
                })
              : t('common.cancel_registration')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
