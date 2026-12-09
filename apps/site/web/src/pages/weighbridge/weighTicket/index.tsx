import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import type { TicketReprintReason } from '@awb/contracts'
import ErrorState from '@/components/ErrorState'
import { usePrintTicket, useWeighingTicket } from '@/hooks/weighbridge'
import { Button } from '@/ui/Button'
import { FormError, FormSuccess } from '@/ui/Field'
import { ArrowLeft, Download, Pencil, Printer } from '@/ui/icons'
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

  if (query.isError)
    return (
      <div className="space-y-6">
        <Button variant="ghost" size="sm" onClick={back}>
          <ArrowLeft className="size-4" />
          Back
        </Button>
        <ErrorState
          message={getErrorMessage(query.error, 'Unable to load the ticket.')}
          onRetry={() => void query.refetch()}
        />
      </div>
    )

  if (query.isPending)
    return <p className="py-10 text-center text-sm text-stone-500">Loading the ticket…</p>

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
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <button
            type="button"
            onClick={back}
            className="flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900"
          >
            <ArrowLeft className="size-4" />
            Truck registrations
          </button>
          <h1 className="text-xl font-semibold text-stone-900">Weighing ticket</h1>
          <p className="text-sm text-stone-500">
            <span className="font-semibold text-stone-900">{ticket.plateNumber}</span>
            <span className="mx-2">·</span>
            <span className="font-mono">{ticket.weighingNumber}</span>
            <span className="mx-2">·</span>
            <span className="font-mono">{ticket.registrationNumber}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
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
        </div>
      </div>

      <FormSuccess
        message={
          notice ??
          (printedCopy
            ? `Copy ${String(printedCopy).padStart(2, '0')} sent to the printer.`
            : (checkedOut ?? null))
        }
      />
      {dialog === null && <FormError message={error} />}

      <div className="flex justify-center rounded-2xl border border-stone-200 bg-stone-100 p-6">
        <pre
          aria-label="Ticket preview"
          className="w-fit bg-white px-5 py-6 font-mono text-[13px] leading-snug text-stone-900 shadow-sm"
        >
          {ticket.text}
        </pre>
      </div>
      <p className="text-center text-xs text-stone-500">
        Each Print is counted as a numbered copy; copies after the first need a reason. Save
        downloads the ticket as a text file.
      </p>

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
    </div>
  )
}
