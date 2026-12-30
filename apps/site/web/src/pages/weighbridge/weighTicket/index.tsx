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
    label: 'Truck registrations',
    onClick: back,
  }

  if (query.isError)
    return (
      <DetailPage back={backLink}>
        <ErrorState
          message={getErrorMessage(query.error, 'Unable to load the ticket.')}
          onRetry={() => void query.refetch()}
        />
      </DetailPage>
    )

  if (query.isPending)
    return (
      <DetailPage back={backLink}>
        <p className="py-10 text-center text-sm text-stone-500">Loading the ticket…</p>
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
      setError(getErrorMessage(failure, 'Unable to print the ticket.'))
    }
  }

  const onCheckOut = async () => {
    setError(null)
    setNotice(null)

    try {
      await checkOut.mutateAsync(registrationId)
      setDialog(null)
      await query.refetch()
      setNotice(`${ticket.plateNumber} checked out; its RFID card is free again. Print the ticket.`)
    } catch (failure) {
      setError(getErrorMessage(failure, 'Unable to check the truck out.'))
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
      title={preview ? 'Registration out' : 'Weighing ticket'}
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
                ? `Copy ${String(printedCopy).padStart(2, '0')} sent to the printer.`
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
              Edit
            </Button>
            <Button
              type="button"
              variant="secondary"
              icon={<Printer className="size-5" />}
              onClick={() => printTicketText(testPrintText(ticket.text))}
            >
              Test print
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
              Check out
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
              Save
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
              Correct
            </Button>
            <Button
              type="button"
              isLoading={print.isPending && dialog === null}
              icon={<Printer className="size-5" />}
              onClick={startPrint}
            >
              Print copy {String(ticket.copyNumber).padStart(2, '0')}
            </Button>
          </>
        )
      }
    >
      <NetCard ticket={ticket} />

      <DetailCard
        flush
        title="Ticket preview"
        description={
          preview
            ? 'Check the net and the ticket. Edit corrects the ticket details with a reason; Test print is not counted as a copy. Check out completes the trip and frees the RFID card.'
            : 'Each Print is counted as a numbered copy; copies after the first need a reason. Save downloads the ticket as a text file.'
        }
        icon={<Printer className="size-4 text-stone-400" />}
      >
        <div className="flex justify-center rounded-b-2xl bg-stone-100 p-6">
          <pre
            aria-label="Ticket preview"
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
            setNotice('Correction saved. Print the ticket again if the driver needs the new one.')
          }}
        />
      )}
    </DetailPage>
  )
}
