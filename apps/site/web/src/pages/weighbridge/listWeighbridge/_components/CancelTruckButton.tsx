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
      setError('Enter why the truck is cancelled.')

      return
    }

    try {
      const cancelled = await cancel.mutateAsync(reason.trim())

      setIsOpen(false)

      onCancelled(
        `${row.plateNumber}: ${cancelled.weighingNumber ? `weighing ${cancelled.weighingNumber}` : cancelled.registrationNumber} cancelled; its RFID card is free again.${cancelled.needsLaneCheck ? ' Its weighbridge could not be freed: check whether the truck is still on it and open the barrier behind it.' : ''}`,
      )
    } catch (failure) {
      setError(getErrorMessage(failure, 'Unable to cancel the truck.'))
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
        Cancel
      </Button>
      {isOpen && (
        <Modal title="Cancel truck" size="md" onClose={() => setIsOpen(false)}>
          <div className="space-y-4 text-sm">
            <p className="text-stone-700">
              Cancel <span className="font-semibold">{row.plateNumber}</span> (
              <span className="font-mono">{row.registrationNumber}</span>)? The truck leaves without{' '}
              {row.firstWeightKg ? 'a second weight' : 'being weighed'}, the registration is
              cancelled and the RFID card is freed. This cannot be undone.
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
                Keep truck
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={cancel.isPending}
                onClick={() => void confirm()}
              >
                Cancel truck
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </span>
  )
}
