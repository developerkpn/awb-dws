import { t } from '@awb/i18n'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import type { TicketReprintReason } from '@awb/contracts'
import { DetailCard, DetailPage } from '@/components/DetailPage'
import ErrorState from '@/components/ErrorState'
import { useCheckOut } from '@/hooks/registration'
import { usePrintTicket, useWeighingTicket } from '@/hooks/weighbridge'
import { Button } from '@/ui/Button'
import { FormError, FormSuccess } from '@/ui/Field'
import { Download, LogOut, Pencil, Printer } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import { downloadText, printTicketText } from '@/utils/weighbridge'
import { CheckOutModal } from './_components/CheckOutModal'
import { CorrectionHistory } from './_components/CorrectionHistory'
import { CorrectionModal } from './_components/CorrectionModal'
import { NetCard } from './_components/NetCard'
import { ReprintModal } from './_components/ReprintModal'

/** Marks a test print so it is never taken for a real copy. */
function testPrintText(text: string) {
  const banner = '*** TEST PRINT - NOT VALID ***'

  return `${banner}\n\n${text}\n${banner}\n`
}

/**
 * Before registration out: a preview to check the net, correct the header and test-print, then Check out.
 * After it: the weighing ticket to print (each press is a numbered copy) and save.
 */
export default function WeighTicket() {
  const { registrationId = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const query = useWeighingTicket(registrationId)
  const print = usePrintTicket(registrationId)
  const checkOut = useCheckOut()
  const [error, setError] = useState<string | null>(null)
  const [printedCopy, setPrintedCopy] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'reprint' | 'correct' | 'checkOut' | null>(null)
  const checkedOut = (location.state as { checkedOut?: string } | null)?.checkedOut
  const preview = query.data?.awaitingCheckOut ?? false
  const back = () => navigate(`/registrations?phase=${preview ? 'REGIST_OUT' : 'COMPLETED'}`)

  const backLink = {
    label: t('common.truck_registrations'),
    onClick: back,
  }

  if (query.isError)
    return (
      <DetailPage back={backLink}>
        <ErrorState
          message={getErrorMessage(query.error, t('weighbridge.unable_to_load_the_ticket'))}
          onRetry={() => void query.refetch()}
        />
      </DetailPage>
    )

  if (query.isPending)
    return (
      <DetailPage back={backLink}>
        <p className="py-10 text-center text-sm text-stone-500">
          {t('weighbridge.loading_the_ticket')}
        </p>
      </DetailPage>
    )

  const ticket = query.data

  const onPrint = async (reason?: TicketReprintReason) => {
    setError(null)
    setNotice(null)

    try {
      const printed = await print.mutateAsync(reason)

      setDialog(null)
      setPrintedCopy(printed.copyNumber)
      printTicketText(printed.text)
    } catch (failure) {
      setError(getErrorMessage(failure, t('weighbridge.unable_to_print_the_ticket')))
    }
  }

  const onCheckOut = async () => {
    setError(null)
    setNotice(null)

    try {
      await checkOut.mutateAsync(registrationId)
      setDialog(null)
      await query.refetch()
      setNotice(t('weighbridge.checked_out_its_rfid_card', { plateNumber: ticket.plateNumber }))
    } catch (failure) {
      setError(getErrorMessage(failure, t('common.unable_to_check_the_truck')))
    }
  }

  const startPrint = () => {
    setError(null)

    if (ticket.copyNumber > 1) setDialog('reprint')
    else void onPrint()
  }

  return (
    <DetailPage
      back={backLink}
      title={preview ? t('common.registration_out') : t('weighbridge.weighing_ticket')}
      subtitle={
        <>
          <span className="font-semibold text-stone-900">{ticket.plateNumber}</span>
          <span className="mx-2">·</span>
          <span className="font-mono">{ticket.weighingNumber}</span>
          <span className="mx-2">·</span>
          <span className="font-mono">{ticket.registrationNumber}</span>
        </>
      }
      alerts={
        <>
          <FormSuccess
            message={
              notice ??
              (printedCopy
                ? t('weighbridge.copy_sent_to_the_printer', {
                    copy: String(printedCopy).padStart(2, '0'),
                  })
                : (checkedOut ?? null))
            }
          />
          {dialog === null && <FormError message={error} />}
        </>
      }
      actions={
        preview ? (
          <>
            <Button
              type="button"
              variant="secondary"
              icon={<Pencil className="size-5" />}
              onClick={() => {
                setNotice(null)
                setDialog('correct')
              }}
            >
              {t('common.edit')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              icon={<Printer className="size-5" />}
              onClick={() => printTicketText(testPrintText(ticket.text))}
            >
              {t('weighbridge.test_print')}
            </Button>
            <Button
              type="button"
              icon={<LogOut className="size-5" />}
              onClick={() => {
                setError(null)
                setNotice(null)
                setDialog('checkOut')
              }}
            >
              {t('common.check_out')}
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="secondary"
              icon={<Download className="size-5" />}
              onClick={() => downloadText(`${ticket.weighingNumber}.txt`, ticket.text)}
            >
              {t('weighbridge.save')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              icon={<Pencil className="size-5" />}
              onClick={() => {
                setNotice(null)
                setDialog('correct')
              }}
            >
              {t('weighbridge.correct')}
            </Button>
            <Button
              type="button"
              isLoading={print.isPending && dialog === null}
              icon={<Printer className="size-5" />}
              onClick={startPrint}
            >
              {t('weighbridge.print_copy', {
                copy: String(ticket.copyNumber).padStart(2, '0'),
              })}
            </Button>
          </>
        )
      }
    >
      <NetCard ticket={ticket} />

      <DetailCard
        flush
        title={t('weighbridge.ticket_preview')}
        description={
          preview ? t('weighbridge.check_the_net') : t('weighbridge.each_print_is_counted_as')
        }
        icon={<Printer className="size-4 text-stone-400" />}
      >
        <div className="flex justify-center rounded-b-2xl bg-stone-100 p-6">
          <pre
            aria-label={t('weighbridge.ticket_preview')}
            className="w-fit bg-white px-5 py-6 font-mono text-[13px] leading-snug text-stone-900 shadow-sm"
          >
            {ticket.text}
          </pre>
        </div>
      </DetailCard>

      <CorrectionHistory corrections={ticket.corrections} />

      {dialog === 'reprint' && (
        <ReprintModal
          copyNumber={ticket.copyNumber}
          isPrinting={print.isPending}
          error={error}
          onClose={() => setDialog(null)}
          onPrint={(reason) => void onPrint(reason)}
        />
      )}
      {dialog === 'checkOut' && (
        <CheckOutModal
          ticket={ticket}
          isCheckingOut={checkOut.isPending}
          error={error}
          onClose={() => {
            setError(null)
            setDialog(null)
          }}
          onCheckOut={() => void onCheckOut()}
        />
      )}
      {dialog === 'correct' && (
        <CorrectionModal
          ticket={ticket}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null)
            setPrintedCopy(null)
            setNotice(t('weighbridge.correction_saved_print_the_ticket'))
          }}
        />
      )}
    </DetailPage>
  )
}
