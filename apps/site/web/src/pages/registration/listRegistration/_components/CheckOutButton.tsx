import { useState } from 'react'
import { useNavigate } from 'react-router'
import type { RegistrationListItem } from '@awb/contracts'
import { useCheckOut } from '@/hooks/registration'
import { Button } from '@/ui/Button'
import { FormError } from '@/ui/Field'
import { LogOut } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { getErrorMessage } from '@/utils/errorHandler'

/**
 * Registration out starts with a preview of the net and the ticket; Check out is pressed there.
 * A truck without a completed weighing has no ticket, so it is checked out from here.
 */
export function CheckOutButton({
  row,
  onCheckedOut,
}: {
  row: RegistrationListItem
  onCheckedOut: (message: string) => void
}) {
  const navigate = useNavigate()
  const checkOut = useCheckOut()
  const [isOpen, setIsOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setError(null)

    try {
      await checkOut.mutateAsync(row.id)

      setIsOpen(false)
      onCheckedOut(`${row.plateNumber} checked out; its RFID card is free again.`)
    } catch (failure) {
      setError(getErrorMessage(failure, 'Unable to check the truck out.'))
    }
  }

  return (
    <span className="text-left whitespace-normal" onClick={(event) => event.stopPropagation()}>
      <Button
        type="button"
        size="sm"
        icon={<LogOut className="size-4" />}
        onClick={() => {
          if (row.hasTicket) {
            navigate(`/weighbridge/${row.id}/ticket`)

            return
          }

          setError(null)
          setIsOpen(true)
        }}
      >
        Check out
      </Button>
      {isOpen && (
        <Modal title="Registration out" size="sm" onClose={() => setIsOpen(false)}>
          <div className="space-y-4 text-sm">
            <p className="text-stone-700">
              Check out <span className="font-semibold">{row.plateNumber}</span> (
              <span className="font-mono">{row.number}</span>)? It has no completed weighing, so
              there is no ticket. The trip is completed and the RFID card is freed.
            </p>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setIsOpen(false)}>
                Cancel
              </Button>
              <Button type="button" isLoading={checkOut.isPending} onClick={() => void confirm()}>
                Check out
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </span>
  )
}
