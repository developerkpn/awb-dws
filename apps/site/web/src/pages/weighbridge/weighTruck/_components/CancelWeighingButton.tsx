import { useState } from 'react'
import { useNavigate } from 'react-router'
import type { WeighingForm } from '@awb/contracts'
import { useCancelWeighing } from '@/hooks/weighbridge'
import { Button } from '@/ui/Button'
import { Field, FormError, Textarea } from '@/ui/Field'
import { Ban } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { getErrorMessage } from '@/utils/errorHandler'

/** Batal: the truck leaves after its first weight without the second; the reason is required. */
export function CancelWeighingButton({ data }: { data: WeighingForm }) {
  const navigate = useNavigate()
  const cancel = useCancelWeighing(data.registrationId)
  const [isOpen, setIsOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setError(null)

    if (reason.trim().length < 3) {
      setError('Enter why the weighing is cancelled.')

      return
    }

    try {
      const cancelled = await cancel.mutateAsync(reason.trim())

      navigate('/weighbridge?step=SECOND', {
        state: {
          saved: `${data.plateNumber}: weighing ${cancelled.weighingNumber} cancelled; its RFID card is free again.`,
        },
      })
    } catch (failure) {
      setError(getErrorMessage(failure, 'Unable to cancel the weighing.'))
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        fullWidth
        icon={<Ban className="size-5" />}
        className="text-red-700 hover:bg-red-50"
        onClick={() => {
          setError(null)
          setIsOpen(true)
        }}
      >
        Cancel weighing
      </Button>
      {isOpen && (
        <Modal title="Cancel weighing" size="md" onClose={() => setIsOpen(false)}>
          <div className="space-y-4 text-sm">
            <p className="text-stone-700">
              Cancel <span className="font-mono">{data.weighing?.number}</span> of{' '}
              <span className="font-semibold">{data.plateNumber}</span>? The truck leaves without a
              second weight, the registration is cancelled and the RFID card is freed. This cannot
              be undone.
            </p>
            <Field label="Reason" required>
              <Textarea
                rows={3}
                maxLength={500}
                autoFocus
                placeholder="e.g. LANGSIR PK, CARGO HABIS"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setIsOpen(false)}>
                Keep weighing
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={cancel.isPending}
                onClick={() => void confirm()}
              >
                Cancel weighing
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
