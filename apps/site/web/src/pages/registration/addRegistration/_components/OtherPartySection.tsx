import { useEffect } from 'react'
import { Controller, useWatch } from 'react-hook-form'
import { DecimalInput } from '@/components/DecimalInput'
import { Field, Input } from '@/ui/Field'
import type { OtherPartySectionProps } from '@/types/registration'
import { ChoiceGroup } from './ChoiceGroup'
import { formatKg } from './defaults'
import { Section } from './Section'

const ANSWERS = [
  {
    value: 'yes',
    label: 'Yes',
    description: 'Enter the whole ticket',
  },
  {
    value: 'no',
    label: 'No',
    description: 'The truck brings no WB ticket',
  },
] as const

function toLocalInput(value: string | undefined) {
  if (!value) return ''

  const date = new Date(value)

  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

const kgOrDash = (value: number | null | undefined) =>
  value === null || value === undefined ? '—' : `${formatKg(value)} kg`

export function OtherPartySection({ form, origin, ticket }: OtherPartySectionProps) {
  const { control, register, formState, setValue } = form
  const intercompany = origin === 'INTERCOMPANY'
  const errors = formState.errors

  const answer = useWatch({
    control,
    name: 'hasOtherPartyWeight',
  })

  const gross = useWatch({
    control,
    name: 'otherPartyGross',
  })

  const tare = useWatch({
    control,
    name: 'otherPartyTare',
  })

  const deduction = useWatch({
    control,
    name: 'otherPartyDeduction',
  })

  const weighed = (Number(gross) || 0) - (Number(tare) || 0)
  const net = weighed - (Number(deduction) || 0)

  // Only a staging ticket states this figure; another party's follows from the typed weights.
  const netBeforeDeduction = intercompany
    ? ticket?.netBeforeDeductionKg
    : gross && tare
      ? weighed
      : null

  // An intercompany truck always brings the staging WB ticket; only an other party is asked.
  useEffect(() => {
    if (intercompany && answer !== true) setValue('hasOtherPartyWeight', true)
  }, [intercompany, answer, setValue])

  // The operator cannot see or clear a typed deduction here; Check fills in the ticket's own.
  useEffect(() => {
    if (intercompany) setValue('otherPartyDeduction', '')
  }, [intercompany, setValue])

  useEffect(() => {
    if (!intercompany) setValue('hasOtherPartyWeight', undefined)
  }, [intercompany, setValue])

  return (
    <Section
      id="otherParty"
      step={4}
      title="Origin WB ticket"
      description={
        intercompany
          ? 'The WB ticket from staging. Check fills it in; complete what is missing.'
          : 'Does the truck carry a weighbridge ticket from an estate, supplier or another mill?'
      }
      invalid={
        !!errors.hasOtherPartyWeight ||
        !!errors.otherPartyReference ||
        !!errors.otherPartyWeighedAt ||
        !!errors.otherPartyGross ||
        !!errors.otherPartyTare ||
        !!errors.otherPartyDeduction
      }
    >
      {!intercompany && (
        <Controller
          control={control}
          name="hasOtherPartyWeight"
          render={({ field }) => (
            <ChoiceGroup
              label="Origin WB ticket"
              // The watched answer, not field.value: a field reset to undefined keeps its old value.
              value={answer === undefined ? undefined : answer ? 'yes' : 'no'}
              options={ANSWERS}
              invalid={!!errors.hasOtherPartyWeight}
              onChange={(value) => field.onChange(value === 'yes')}
            />
          )}
        />
      )}
      {errors.hasOtherPartyWeight && (
        <p role="alert" className="mt-2 text-sm text-brand-700">
          {errors.hasOtherPartyWeight.message}
        </p>
      )}

      {answer && (
        <div className={`grid gap-4 sm:grid-cols-3 ${intercompany ? '' : 'mt-5'}`}>
          <Field label="Gross (kg)" required error={errors.otherPartyGross?.message}>
            <DecimalInput form={form} name="otherPartyGross" placeholder="Enter the gross in kg" />
          </Field>
          <Field label="Tare (kg)" required error={errors.otherPartyTare?.message}>
            <DecimalInput form={form} name="otherPartyTare" placeholder="Enter the tare in kg" />
          </Field>
          <div className="rounded-xl bg-stone-50 px-4 py-3">
            <p className="text-xs text-stone-500">Net before deduction</p>
            <p className="mt-1 text-xl font-semibold text-stone-900">
              {kgOrDash(netBeforeDeduction)}
            </p>
          </div>
          {intercompany ? (
            <div className="rounded-xl bg-stone-50 px-4 py-3">
              <p className="text-xs text-stone-500">Deduction</p>
              <p className="mt-1 text-xl font-semibold text-stone-900">
                {kgOrDash(ticket?.deductionKg)}
              </p>
              {errors.otherPartyDeduction && (
                <p role="alert" className="ui-field-error">
                  {errors.otherPartyDeduction.message}
                </p>
              )}
            </div>
          ) : (
            <Field label="Deduction (kg)" error={errors.otherPartyDeduction?.message}>
              <DecimalInput
                form={form}
                name="otherPartyDeduction"
                placeholder="Only if the ticket has one"
              />
            </Field>
          )}
          <div className="rounded-xl bg-stone-50 px-4 py-3">
            <p className="text-xs text-stone-500">Net</p>
            <p className="mt-1 text-xl font-semibold text-stone-900">{formatKg(net)} kg</p>
          </div>
          <Field label="Ticket number" required error={errors.otherPartyReference?.message}>
            <Input placeholder="Enter the ticket number" {...register('otherPartyReference')} />
          </Field>
          <Controller
            control={control}
            name="otherPartyWeighedAt"
            render={({ field }) => (
              <Field label="Weighed at" required error={errors.otherPartyWeighedAt?.message}>
                <Input
                  type="datetime-local"
                  value={toLocalInput(field.value)}
                  onBlur={field.onBlur}
                  onChange={(event) =>
                    field.onChange(
                      event.target.value ? new Date(event.target.value).toISOString() : '',
                    )
                  }
                />
              </Field>
            )}
          />
        </div>
      )}
    </Section>
  )
}
