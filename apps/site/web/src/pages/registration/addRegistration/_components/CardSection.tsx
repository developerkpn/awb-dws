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
      ? `This card is still with ${heldBy.number} (${heldBy.plateNumber}). Finish or cancel that registration first.`
      : undefined)

  const queueError = formState.errors.queueTicketNumber?.message

  return (
    <Section
      id="card"
      step={1}
      title={withQueue ? 'Queue ticket & RFID card' : 'RFID card'}
      description={
        withQueue
          ? 'The ticket the truck got at the buffer parking, and the card the driver taps at every stage.'
          : 'The card the driver taps at every stage, from the weighbridge to the exit.'
      }
      invalid={!!error || !!queueError}
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {withQueue && (
          <Field
            label="Queue ticket"
            required={queueMode === 'required'}
            error={queueError}
            hint={
              queueMode === 'optional'
                ? 'Leave empty when the truck did not queue at the buffer parking.'
                : undefined
            }
          >
            <Input
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. CPO-001"
              className="uppercase placeholder:normal-case"
              {...register('queueTicketNumber')}
              onKeyDown={keepEnter}
            />
          </Field>
        )}
        <div className="space-y-2">
          <Field label="Card number" required error={error}>
            <Input
              autoComplete="off"
              spellCheck={false}
              placeholder="Tap the card"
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
              Card is free to use
            </p>
          ) : (
            !typed && (
              <p className="flex items-center gap-2 text-sm text-stone-500">
                <Contactless className="size-5 text-stone-400" />
                Waiting for a card
              </p>
            )
          )}
        </div>
      </div>
    </Section>
  )
}
