import { t } from '@awb/i18n'
import { useState } from 'react'
import { Button, Field, Input } from '@awb/ui'
import { useCancelBel } from '@/hooks/bel'
import { Modal } from '@/ui'
import { getErrorMessage } from '@/utils/errorHandler'

export default function CancelBelModal({
  registration,
  onClose,
}: {
  registration: { id: string; number: string; version: number }
  onClose: () => void
}) {
  const cancelMutation = useCancelBel(registration.id)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    const trimmed = reason.trim()

    if (trimmed.length < 3) {
      setError(t('common.enter_a_reason_of_at'))

      return
    }

    setError(null)

    try {
      await cancelMutation.mutateAsync({
        reason: trimmed,
        version: registration.version,
      })

      onClose()
    } catch (err) {
      setError(getErrorMessage(err, t('bel.could_not_cancel_bel_registration')))
    }
  }

  return (
    <Modal
      title={t('common.cancel_with_number', { number: registration.number })}
      onClose={onClose}
    >
      <div className="space-y-4">
        <p className="text-sm text-stone-600">{t('bel.the_registration_is_cancelled')}</p>
        <Field label={t('common.reason')} required error={error}>
          <Input
            aria-label={t('common.cancellation_reason')}
            placeholder={t('bel.enter_reason_min_3_characters')}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {t('bel.keep_registration')}
          </Button>
          <Button
            variant="danger"
            isLoading={cancelMutation.isPending}
            onClick={() => void confirm()}
          >
            {t('common.cancel_registration')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
