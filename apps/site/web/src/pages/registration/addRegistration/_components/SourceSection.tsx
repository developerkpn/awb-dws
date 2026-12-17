import { useEffect, useState } from 'react'
import type { FieldPath } from 'react-hook-form'
import type {
  RegistrationCreateInput,
  RegistrationPrefill,
  RegistrationPrefillField,
  RegistrationTruckChoices,
} from '@awb/contracts'
import { useConfirm } from '@awb/ui'
import { useRegistrationLookup } from '@/hooks/registration'
import { Button, IconButton } from '@/ui/Button'
import { Field, Input } from '@/ui/Field'
import { Camera, CheckCircle, QrCode, X } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import type { RegistrationSectionProps } from '@/types/registration'
import { emptyRegistration } from './defaults'
import { QrScanner } from './QrScanner'
import { Section } from './Section'

const PREFILL_NOTE = 'prefill'

/** A scanner types the QR text and presses Enter, the same as typing the number by hand. */
export function SourceSection({ form }: RegistrationSectionProps) {
  const confirm = useConfirm()
  const lookup = useRegistrationLookup()
  const [typed, setTyped] = useState('')
  const [filled, setFilled] = useState<RegistrationPrefill | null>(null)
  const [choices, setChoices] = useState<RegistrationTruckChoices | null>(null)
  const [scanning, setScanning] = useState(false)
  const sourceError = form.formState.errors.sourceCode?.message

  // The card, queue ticket and photo belong to this visit, so a code never replaces them.
  const restart = (prefill: RegistrationPrefill | null) => {
    const current = form.getValues()

    form.reset(
      {
        ...emptyRegistration(),
        ...prefill?.values,
        source: prefill?.source ?? 'MANUAL',
        sourceCode: prefill?.code ?? '',
        cardNumber: current.cardNumber,
        queueTicketNumber: current.queueTicketNumber,
        driverPhoto: current.driverPhoto,
      },
      { keepDefaultValues: true },
    )

    for (const [field, message] of Object.entries(prefill?.fieldNotes ?? {}))
      form.setError(field as RegistrationPrefillField, {
        type: PREFILL_NOTE,
        message,
      })

    setFilled(prefill)
  }

  // A note under an input goes away once the operator changes that input.
  useEffect(() => {
    const watcher = form.watch((_, { name }) => {
      const field = name as FieldPath<RegistrationCreateInput> | undefined

      if (field && form.getFieldState(field).error?.type === PREFILL_NOTE) form.clearErrors(field)
    })

    return () => watcher.unsubscribe()
  }, [form])

  const search = async (value = typed) => {
    const code = value.trim().toUpperCase()

    if (!code || lookup.isPending) return

    let prefill: RegistrationPrefill

    try {
      const found = await lookup.mutateAsync(code)

      if ('trucks' in found) {
        setChoices(found)

        return
      }

      prefill = found
    } catch {
      return
    }

    const { dirtyFields } = form.formState
    const typedFields = Object.keys(dirtyFields).filter((key) => key !== 'cardNumber')

    if (typedFields.length) {
      const ok = await confirm({
        title: 'Replace what is typed?',
        description: `The form is filled again from ${prefill.code}. The card and photo stay.`,
        confirmLabel: 'Replace',
        cancelLabel: 'Keep my values',
      })

      if (!ok) return
    }

    restart(prefill)
    setTyped('')
    setChoices(null)
  }

  const clear = () => {
    restart(null)
    setChoices(null)
    lookup.reset()
  }

  return (
    <Section
      id="source"
      title="Driver's code"
      description="Scan the QR the driver brings, or type the pre-registration code or number or the upstream weighbridge ticket number. The form fills in; check it before saving."
      invalid={!!sourceError}
    >
      {filled ? (
        <div className="space-y-3 rounded-lg bg-emerald-50 p-4 ring-1 ring-emerald-200">
          <div className="flex items-start justify-between gap-3">
            <p className="flex items-start gap-2 font-medium text-stone-900">
              <CheckCircle className="mt-0.5 size-4.5 shrink-0 text-emerald-600" />
              {filled.title}
            </p>
            <IconButton
              label="Clear and fill in by hand"
              onClick={clear}
              className="-my-1.5 -mr-1.5 shrink-0 text-stone-500 hover:bg-emerald-100 hover:text-stone-900"
            >
              <X className="size-4.5" />
            </IconButton>
          </div>
          {filled.notes.length > 0 && (
            <ul className="list-disc space-y-1 pl-7 text-sm text-stone-700">
              {filled.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
        </div>
      ) : choices ? (
        <div className="space-y-3 rounded-lg bg-stone-50 p-4 ring-1 ring-stone-200">
          <p className="font-medium text-stone-900">
            {choices.number} · {choices.partnerName}: pick the truck at the gate
          </p>
          <ul className="divide-y divide-stone-200 rounded-lg bg-white ring-1 ring-stone-200">
            {choices.trucks.map((truck) => (
              <li key={truck.code}>
                <button
                  type="button"
                  disabled={lookup.isPending}
                  onClick={() => void search(truck.code)}
                  className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-left text-sm hover:bg-stone-50 disabled:opacity-60"
                >
                  <span className="font-mono font-semibold text-stone-900">
                    {truck.plateNumber ?? 'No plate'}
                  </span>
                  <span className="text-stone-600">{truck.driverName ?? 'No driver'}</span>
                  <span className="text-stone-600">
                    {truck.documents.join(', ')}
                    {truck.loadingDate ? ` · ${truck.loadingDate}` : ''}
                  </span>
                  <span className="font-mono text-xs text-stone-500">{truck.code}</span>
                </button>
              </li>
            ))}
          </ul>
          {lookup.isError && (
            <p className="text-sm text-red-700">
              {getErrorMessage(lookup.error, 'The code was not found')}
            </p>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={clear}>
            Back
          </Button>
        </div>
      ) : (
        <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Field
            label="Code"
            error={
              sourceError ??
              (lookup.isError ? getErrorMessage(lookup.error, 'The code was not found') : undefined)
            }
            hint="Leave empty to fill in the form by hand."
          >
            <div className="relative">
              <Input
                autoComplete="off"
                spellCheck={false}
                placeholder="Scan the QR or type the code or number"
                className="pr-12 uppercase placeholder:normal-case"
                value={typed}
                onChange={(event) => {
                  setTyped(event.target.value)

                  if (lookup.isError) lookup.reset()
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return

                  event.preventDefault()
                  void search()
                }}
              />
              <button
                type="button"
                title="Scan with the camera"
                aria-label="Scan with the camera"
                disabled={lookup.isPending}
                onClick={() => setScanning(true)}
                className="absolute inset-y-1 right-1 flex items-center rounded-md px-2.5 text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 disabled:opacity-50"
              >
                <Camera className="size-5" />
              </button>
            </div>
          </Field>
          <Button
            type="button"
            variant="secondary"
            className="sm:mt-6"
            disabled={!typed.trim() || lookup.isPending}
            onClick={() => void search()}
          >
            <QrCode className="size-4" />
            {lookup.isPending ? 'Looking up…' : 'Fill in'}
          </Button>
        </div>
      )}
      {scanning && (
        <QrScanner
          onClose={() => setScanning(false)}
          onScan={(text) => {
            setScanning(false)
            setTyped(text)
            void search(text)
          }}
        />
      )}
    </Section>
  )
}
