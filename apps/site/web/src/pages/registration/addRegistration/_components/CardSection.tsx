import { t } from '@awb/i18n'
import type { KeyboardEvent } from 'react'
import { useWatch } from 'react-hook-form'
import { useCardStatus, useRegistrationSettings } from '@/hooks/registration'
import { useDebounce } from '@/hooks/useDebounce'
import { Field, Input } from '@/ui/Field'
import { CheckCircle, Contactless } from '@/ui/icons'
import type { RegistrationSectionProps } from '@/types/registration'
import { Section } from './Section'

/** Desk readers type the number and then press Enter, which must not do anything else. */
const keepEnter = (event: KeyboardEvent) => {
  if (event.key === 'Enter') event.preventDefault()
}

export function CardSection({ form }: RegistrationSectionProps) {
  const { control, formState, register, trigger } = form
  const queueMode = useRegistrationSettings().data?.queueTicket ?? 'off'
  const withQueue = queueMode !== 'off'

  const card = useWatch({
    control,
    name: 'cardNumber',
  })

  const typed = useDebounce((card ?? '').trim().toUpperCase(), 300)
  const status = useCardStatus(typed)
  const checked = status.data?.cardNumber === typed ? status.data : undefined

  const heldBy = checked?.heldBy

  const error =
    formState.errors.cardNumber?.message ??
    (heldBy
      ? t('registration.this_card_is_still', {
          number: heldBy.number,
          plateNumber: heldBy.plateNumber,
        })
      : undefined)

  const queueError = formState.errors.queueTicketNumber?.message

  return (
    <Section
      id="card"
      step={1}
      title={withQueue ? t('registration.queue_ticket_rfid_card') : t('common.rfid_card')}
      description={
        withQueue
          ? t('registration.the_ticket_the_truck_got')
          : t('registration.the_card_the_driver_taps')
      }
      invalid={!!error || !!queueError}
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {withQueue && (
          <Field
            label={t('registration.queue_ticket')}
            required={queueMode === 'required'}
            error={queueError}
            hint={
              queueMode === 'optional' ? t('registration.leave_empty_when_the_truck') : undefined
            }
          >
            <Input
              autoComplete="off"
              spellCheck={false}
              placeholder={t('registration.e_g_cpo_001')}
              className="uppercase placeholder:normal-case"
              {...register('queueTicketNumber')}
              onKeyDown={keepEnter}
            />
          </Field>
        )}
        <div className="space-y-2">
          <Field label={t('registration.card_number')} required error={error}>
            <Input
              autoComplete="off"
              spellCheck={false}
              placeholder={t('registration.tap_the_card')}
              className="uppercase placeholder:normal-case"
              {...register('cardNumber')}
              onKeyDown={(event) => {
                keepEnter(event)

                if (event.key === 'Enter') void trigger('cardNumber')
              }}
            />
          </Field>
          {checked && !heldBy ? (
            <p className="flex items-center gap-2 text-sm text-stone-700">
              <CheckCircle className="size-4.5 text-emerald-600" />
              {t('registration.card_is_free_to_use')}
            </p>
          ) : (
            !typed && (
              <p className="flex items-center gap-2 text-sm text-stone-500">
                <Contactless className="size-5 text-stone-400" />
                {t('registration.waiting_for_a_card')}
              </p>
            )
          )}
        </div>
      </div>
    </Section>
  )
}
