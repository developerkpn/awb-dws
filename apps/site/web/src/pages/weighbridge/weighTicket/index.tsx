import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import type { TicketReprintReason } from '@awb/contracts'
import { DetailCard, DetailPage } from '@/components/DetailPage'
import ErrorState from '@/components/ErrorState'
import { usePrintTicket, useWeighingTicket } from '@/hooks/weighbridge'
import { Button } from '@/ui/Button'
import { FormError, FormSuccess } from '@/ui/Field'
import { Download, Pencil, Printer } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import { downloadText, printTicketText } from '@/utils/weighbridge'
import { CorrectionHistory } from './_components/CorrectionHistory'
import { CorrectionModal } from './_components/CorrectionModal'
import { ReprintModal } from './_components/ReprintModal'

/** The weighing ticket after the registration out: preview, print (each press is a numbered copy) and save. */
export default function WeighTicket() {
  const { registrationId = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const query = useWeighingTicket(registrationId)
  const print = usePrintTicket(registrationId)
  const [error, setError] = useState<string | null>(null)
  const [printedCopy, setPrintedCopy] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'reprint' | 'correct' | null>(null)
  const checkedOut = (location.state as { checkedOut?: string } | null)?.checkedOut
  const back = () => navigate('/registrations?phase=COMPLETED')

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

  const startPrint = () => {
    setError(null)

    if (ticket.copyNumber > 1) setDialog('reprint')
    else void onPrint()
  }

  return (
    <DetailPage
      back={backLink}
      title="Weighing ticket"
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
      }
    >
      <DetailCard
        flush
        title="Ticket preview"
        description="Each Print is counted as a numbered copy; copies after the first need a reason. Save downloads the ticket as a text file."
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
