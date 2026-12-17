import { useState } from 'react'
import type { RegistrationPrefill } from '@awb/contracts'
import { useConfirm } from '@awb/ui'
import { useRegistrationLookup } from '@/hooks/registration'
import { Button } from '@/ui/Button'
import { Field, Input } from '@/ui/Field'
import { CheckCircle, QrCode } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import type { RegistrationSectionProps } from '@/types/registration'
import { emptyRegistration } from './defaults'
import { Section } from './Section'

/** A scanner types the QR text and presses Enter, the same as typing the number by hand. */
export function SourceSection({ form }: RegistrationSectionProps) {
  const confirm = useConfirm()
  const lookup = useRegistrationLookup()
  const [typed, setTyped] = useState('')
  const [filled, setFilled] = useState<RegistrationPrefill | null>(null)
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

    setFilled(prefill)
  }

  const search = async () => {
    const code = typed.trim().toUpperCase()

    if (!code || lookup.isPending) return

    let prefill: RegistrationPrefill

    try {
      prefill = await lookup.mutateAsync(code)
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
  }

  const clear = () => {
    restart(null)
    lookup.reset()
  }

  return (
    <Section
      id="source"
      title="Driver's code"
      description="Scan the QR the driver brings, or type the upstream weighbridge ticket number. The form fills in; check it before saving."
      invalid={!!sourceError}
    >
      {filled ? (
        <div className="space-y-3 rounded-lg bg-emerald-50 p-4 ring-1 ring-emerald-200">
          <p className="flex items-start gap-2 font-medium text-stone-900">
            <CheckCircle className="mt-0.5 size-4.5 shrink-0 text-emerald-600" />
            {filled.title}
          </p>
          {filled.notes.length > 0 && (
            <ul className="list-disc space-y-1 pl-7 text-sm text-stone-700">
              {filled.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={clear}>
            Clear and fill in by hand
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
            <Input
              autoComplete="off"
              spellCheck={false}
              placeholder="Scan the QR or type the ticket number"
              className="uppercase placeholder:normal-case"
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
    </Section>
  )
}
