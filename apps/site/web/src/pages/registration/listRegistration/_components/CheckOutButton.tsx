import { t } from '@awb/i18n'
import { rich } from '@awb/ui'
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
      onCheckedOut(t('registration.checked_out_its_rfid_card', { plateNumber: row.plateNumber }))
    } catch (failure) {
      setError(getErrorMessage(failure, t('common.unable_to_check_the_truck')))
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
        {t('common.check_out')}
      </Button>
      {isOpen && (
        <Modal title={t('common.registration_out')} size="sm" onClose={() => setIsOpen(false)}>
          <div className="space-y-4 text-sm">
            <p className="text-stone-700">
              {rich('registration.check_out_without_ticket', {
                plate: <span className="font-semibold">{row.plateNumber}</span>,
                number: <span className="font-mono">{row.number}</span>,
              })}
            </p>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setIsOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="button" isLoading={checkOut.isPending} onClick={() => void confirm()}>
                {t('common.check_out')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </span>
  )
}
