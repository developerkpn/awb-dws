import { t } from '@awb/i18n'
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
import { Camera, CheckCircle, QrCode, Search, X } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import type { RegistrationOrigin, SourceSectionProps } from '@/types/registration'
import { ChoiceGroup } from './ChoiceGroup'
import { emptyRegistration } from './defaults'
import { QrScanner } from './QrScanner'
import { Section } from './Section'

const PREFILL_NOTE = 'prefill'

/** Fields a code or another origin never replaces, or that the form answers by itself. */
const KEPT_FIELDS = new Set([
  'cardNumber',
  'queueTicketNumber',
  'driverPhoto',
  'hasOtherPartyWeight',
])

const ORIGIN_OPTIONS = [
  {
    value: 'INTERCOMPANY',
    label: t('registration.intercompany'),
    description: t('registration.type_the_wb_ticket_number'),
  },
  {
    value: 'OTHER_PARTY',
    label: t('registration.other_party'),
    description: t('registration.scan_the_qr_the_driver'),
  },
] as const

/** A scanner types the QR text and presses Enter, the same as typing the number by hand. */
export function SourceSection({
  form,
  origin,
  onOriginChange,
  filled,
  onFilledChange,
}: SourceSectionProps) {
  const confirm = useConfirm()
  const lookup = useRegistrationLookup()
  const [typed, setTyped] = useState('')
  const [choices, setChoices] = useState<RegistrationTruckChoices | null>(null)
  const [scanning, setScanning] = useState(false)
  const [originError, setOriginError] = useState<string | null>(null)
  const intercompany = origin === 'INTERCOMPANY'
  const sourceError = form.formState.errors.sourceCode?.message

  // The card, queue ticket and photo belong to this visit, so a code never replaces them.
  const restart = (prefill: RegistrationPrefill | null) => {
    const current = form.getValues()

    form.reset(
      {
        ...emptyRegistration(),
        ...prefill?.values,
        // An intercompany truck always brings its ticket, also when its weights are incomplete.
        ...(intercompany ? { hasOtherPartyWeight: true } : {}),
        source: prefill?.source ?? 'MANUAL',
        sourceCode: prefill?.code ?? '',
        cardNumber: current.cardNumber,
        queueTicketNumber: current.queueTicketNumber,
        driverPhoto: current.driverPhoto,
      },
      { keepDefaultValues: true },
    )

    for (const [field, message] of Object.entries(prefill?.fieldNotes ?? {}))
      form.setError(
        // Intercompany hides the Yes/No question, so its note goes on the weight to type.
        intercompany && field === 'hasOtherPartyWeight'
          ? 'otherPartyGross'
          : (field as RegistrationPrefillField),
        {
          type: PREFILL_NOTE,
          message,
        },
      )

    onFilledChange(prefill)
  }

  // A note under an input goes away once the operator changes that input.
  useEffect(() => {
    const watcher = form.watch((_, { name }) => {
      const field = name as FieldPath<RegistrationCreateInput> | undefined

      if (field && form.getFieldState(field).error?.type === PREFILL_NOTE) form.clearErrors(field)
    })

    return () => watcher.unsubscribe()
  }, [form])

  const hasTyped = () =>
    Object.keys(form.formState.dirtyFields).some((key) => !KEPT_FIELDS.has(key))

  const search = async (value = typed) => {
    const code = value.trim().toUpperCase()

    if (!code || lookup.isPending) return

    let prefill: RegistrationPrefill

    try {
      const found = await lookup.mutateAsync(code)

      const upstream = !('trucks' in found) && found.source === 'UPSTREAM'

      if (intercompany !== upstream) {
        setOriginError(
          intercompany
            ? t('registration.is_not_a_wb_ticket', { code })
            : t('registration.is_a_wb_ticket', { code }),
        )

        return
      }

      if ('trucks' in found) {
        setChoices(found)

        return
      }

      prefill = found
    } catch {
      return
    }

    if (hasTyped()) {
      const ok = await confirm({
        title: t('registration.replace_what_is_typed'),
        description: t('registration.the_form_is_filled_again', { code: prefill.code }),
        confirmLabel: t('common.replace'),
        cancelLabel: t('registration.keep_my_values'),
      })

      if (!ok) {
        if (filled) setTyped(filled.code)

        return
      }
    }

    restart(prefill)
    setTyped(prefill.code)
    setChoices(null)
  }

  const clear = () => {
    restart(null)
    setTyped('')
    setChoices(null)
    setOriginError(null)
    lookup.reset()
  }

  // Nothing was filled from the truck list, so leaving it keeps the form.
  const closeChoices = () => {
    setChoices(null)
    setTyped(filled?.code ?? '')
    lookup.reset()
  }

  const pickOrigin = async (value: RegistrationOrigin) => {
    if (value === origin || lookup.isPending) return

    if (filled || (choices && hasTyped())) {
      const ok = await confirm({
        title: t('registration.change_the_truck_origin'),
        description: t('registration.what_is_filled'),
        confirmLabel: t('registration.change_and_clear'),
        cancelLabel: t('registration.keep_my_values'),
      })

      if (!ok) return
    }

    if (filled || choices) clear()

    onOriginChange(value)
    setTyped('')
    setOriginError(null)
    lookup.reset()
  }

  const codeError =
    sourceError ??
    originError ??
    (lookup.isError
      ? getErrorMessage(lookup.error, t('registration.the_code_was_not_found'))
      : undefined)

  return (
    <Section
      id="source"
      title={t('registration.truck_origin')}
      description={t('registration.intercompany_type_the_wb_ticket')}
      invalid={!!sourceError}
    >
      <div className="mb-4">
        <ChoiceGroup
          label={t('registration.truck_origin')}
          value={origin}
          options={ORIGIN_OPTIONS}
          disabled={lookup.isPending}
          onChange={(value) => void pickOrigin(value)}
        />
      </div>
      <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Field
          label={intercompany ? t('registration.wb_ticket_number') : t('common.code')}
          error={codeError}
          hint={t('registration.leave_empty_to_fill')}
        >
          <div className="relative">
            <Input
              autoComplete="off"
              spellCheck={false}
              placeholder={
                intercompany
                  ? t('registration.type_the_wb_ticket_number_2')
                  : t('registration.scan_the_qr_or_type')
              }
              className={`uppercase placeholder:normal-case ${intercompany ? '' : 'pr-12'}`}
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value)
                setOriginError(null)

                if (lookup.isError) lookup.reset()
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return

                event.preventDefault()
                void search()
              }}
            />
            {!intercompany && (
              <button
                type="button"
                title={t('registration.scan_with_the_camera')}
                aria-label={t('registration.scan_with_the_camera')}
                disabled={lookup.isPending}
                onClick={() => setScanning(true)}
                className="absolute inset-y-1 right-1 flex items-center rounded-md px-2.5 text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 disabled:opacity-50"
              >
                <Camera className="size-5" />
              </button>
            )}
          </div>
        </Field>
        <Button
          type="button"
          variant="secondary"
          className="sm:mt-6"
          disabled={!typed.trim() || lookup.isPending}
          onClick={() => void search()}
        >
          {intercompany ? <Search className="size-4" /> : <QrCode className="size-4" />}
          {lookup.isPending
            ? t('registration.looking_up')
            : intercompany
              ? t('registration.check')
              : t('registration.fill_in')}
        </Button>
      </div>
      {choices ? (
        <div className="mt-4 space-y-3 rounded-lg bg-stone-50 p-4 ring-1 ring-stone-200">
          <p className="font-medium text-stone-900">
            {t('registration.pick_the_truck_at', {
              number: choices.number,
              partnerName: choices.partnerName,
            })}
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
                    {truck.plateNumber ?? t('registration.no_plate')}
                  </span>
                  <span className="text-stone-600">
                    {truck.driverName ?? t('registration.no_driver')}
                  </span>
                  <span className="text-stone-600">
                    {truck.documents.join(', ')}
                    {truck.loadingDate ? ` · ${truck.loadingDate}` : ''}
                  </span>
                  <span className="font-mono text-xs text-stone-500">{truck.code}</span>
                </button>
              </li>
            ))}
          </ul>
          <Button type="button" variant="ghost" size="sm" onClick={closeChoices}>
            {t('common.back')}
          </Button>
        </div>
      ) : (
        filled && (
          <div className="mt-4 space-y-3 rounded-lg bg-emerald-50 p-4 ring-1 ring-emerald-200">
            <div className="flex items-start justify-between gap-3">
              <p className="flex items-start gap-2 font-medium text-stone-900">
                <CheckCircle className="mt-0.5 size-4.5 shrink-0 text-emerald-600" />
                {filled.title}
              </p>
              <IconButton
                label={t('registration.clear_and_fill')}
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
        )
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
