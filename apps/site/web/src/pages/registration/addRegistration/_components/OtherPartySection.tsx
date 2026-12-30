import { t } from '@awb/i18n'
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
    label: t('common.yes'),
    description: t('registration.enter_the_whole_ticket'),
  },
  {
    value: 'no',
    label: t('common.no'),
    description: t('registration.the_truck_brings_no_wb'),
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
      title={t('registration.origin_wb_ticket')}
      description={
        intercompany
          ? t('registration.the_wb_ticket_from_staging')
          : t('registration.does_the_truck_carry')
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
              label={t('registration.origin_wb_ticket')}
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
          <Field
            label={t('registration.gross_kg')}
            required
            error={errors.otherPartyGross?.message}
          >
            <DecimalInput
              form={form}
              name="otherPartyGross"
              placeholder={t('registration.enter_the_gross_in_kg')}
            />
          </Field>
          <Field label={t('registration.tare_kg')} required error={errors.otherPartyTare?.message}>
            <DecimalInput
              form={form}
              name="otherPartyTare"
              placeholder={t('registration.enter_the_tare_in_kg')}
            />
          </Field>
          <div className="rounded-xl bg-stone-50 px-4 py-3">
            <p className="text-xs text-stone-500">{t('registration.net_before_deduction')}</p>
            <p className="mt-1 text-xl font-semibold text-stone-900">
              {kgOrDash(netBeforeDeduction)}
            </p>
          </div>
          {intercompany ? (
            <div className="rounded-xl bg-stone-50 px-4 py-3">
              <p className="text-xs text-stone-500">{t('common.deduction')}</p>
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
            <Field
              label={t('registration.deduction_kg')}
              error={errors.otherPartyDeduction?.message}
            >
              <DecimalInput
                form={form}
                name="otherPartyDeduction"
                placeholder={t('registration.only_if_the_ticket')}
              />
            </Field>
          )}
          <div className="rounded-xl bg-stone-50 px-4 py-3">
            <p className="text-xs text-stone-500">{t('common.net')}</p>
            <p className="mt-1 text-xl font-semibold text-stone-900">{formatKg(net)} kg</p>
          </div>
          <Field
            label={t('registration.ticket_number')}
            required
            error={errors.otherPartyReference?.message}
          >
            <Input
              placeholder={t('common.enter_the_ticket_number')}
              {...register('otherPartyReference')}
            />
          </Field>
          <Controller
            control={control}
            name="otherPartyWeighedAt"
            render={({ field }) => (
              <Field
                label={t('common.weighed_at')}
                required
                error={errors.otherPartyWeighedAt?.message}
              >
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
