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
  const trucks = (count: number) => `${count} truck${count === 1 ? '' : 's'}`

  const confirm = async () => {
    if (reason.trim().length < 3) {
      setError('Enter a reason of at least 3 characters.')

      return
    }

    setError(null)

    const failed = await onConfirm(reason.trim())

    if (failed) setError(failed)
    else onClose()
  }

  return (
    <Modal
      title={kept ? `Cancel the remaining trucks of ${number}` : `Cancel ${number}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <p className="text-sm text-stone-600">
          {kept
            ? `${trucks(cancelled)} without a loading note will be cancelled and their quantity goes back to the delivery order. The ${trucks(kept)} that already have a loading note stay as they are.`
            : `All ${trucks(cancelled)} will be cancelled and their quantity goes back to the delivery order.`}{' '}
          This cannot be undone.
        </p>
        <Field label="Reason" required error={error}>
          <Input
            aria-label="Cancellation reason"
            placeholder="Why are these trucks cancelled?"
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Keep them
          </Button>
          <Button variant="danger" isLoading={isPending} onClick={() => void confirm()}>
            {kept ? `Cancel ${trucks(cancelled)}` : 'Cancel registration'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
