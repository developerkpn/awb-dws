import { t } from '@awb/i18n'
import { useState } from 'react'
import { Button, Field, FormError, Textarea } from '@awb/ui'
import { Modal } from '@/ui/Modal'
import { CheckCircle, XCircle } from '@/ui/icons'
import { useApproveDriverRequest, useRejectDriverRequest } from '@/hooks/driverRequest'
import { getErrorMessage } from '@/utils/errorHandler'
import { kindNoun } from '@/utils/requestKind'
import type { DriverRequestReviewDialogProps } from '@/types/driverRequest'

export function ReviewDialog({ action, onClose }: DriverRequestReviewDialogProps) {
  const approve = useApproveDriverRequest()
  const reject = useRejectDriverRequest()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (!action) return null

  const approving = action.type === 'approve'
  const pending = approve.isPending || reject.isPending
  const plant = action.request.plantName ?? t('driver_request.the_requested_plant')

  const close = () => {
    if (pending) return

    setText('')
    setError(null)
    onClose()
  }

  const submit = async () => {
    if (!approving && !text.trim()) {
      setError(t('driver_request.enter_a_rejection_reason'))

      return
    }

    try {
      if (approving)
        await approve.mutateAsync({
          id: action.request.id,
          note: text.trim() || undefined,
        })
      else
        await reject.mutateAsync({
          id: action.request.id,
          rejectionReason: text.trim(),
        })

      setText('')
      setError(null)
      onClose()
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  return (
    <Modal
      title={approving ? t('driver_request.approve_request') : t('driver_request.reject_request')}
      onClose={close}
    >
      <div className="space-y-4">
        <p className="text-sm text-stone-600">
          {action.request.kind === 'DRIVER'
            ? `${action.request.driverName} · SIM ${action.request.driverLicenseNumber}`
            : t('driver_request.vehicle', {
                vehiclePlateNumber: action.request.vehiclePlateNumber,
              })}
        </p>
        {approving && (
          <p className="rounded-lg bg-stone-50 p-3 text-sm text-stone-600">
            {t('driver_request.after_approval', {
              noun: kindNoun(action.request.kind),
              plant,
            })}
          </p>
        )}
        <Field
          label={
            approving
              ? t('driver_request.note_for_the_requester')
              : t('driver_request.rejection_reason')
          }
          required={!approving}
        >
          <Textarea
            rows={3}
            maxLength={500}
            value={text}
            placeholder={
              approving ? t('common.optional') : t('driver_request.explain_what_needs_to_be')
            }
            onChange={(event) => {
              setText(event.target.value)
              setError(null)
            }}
          />
        </Field>
        {error && <FormError message={error} />}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={approving ? 'primary' : 'secondary'}
            isLoading={pending}
            onClick={() => void submit()}
          >
            {approving ? <CheckCircle className="size-4" /> : <XCircle className="size-4" />}
            {approving ? t('common.approve') : t('common.reject')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
