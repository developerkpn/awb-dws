import { Field, Input } from '@/ui/Field'
import type { GroupProps, RegistrationSectionProps } from '@/types/registration'
import { Section } from './Section'

const FLAGS = [
  ['isDifferentEstate', 'Estate differs from the DO'],
  ['isReturn', 'Return'],
  ['needsLastWeighingCheck', 'Check on last weighing (remaining lot)'],
  ['needsContainerCheck', 'Container check needed'],
] as const

function Group({ title, children }: GroupProps) {
  return (
    <div className="space-y-3">
      <h3 className="text-xs font-semibold tracking-wide text-stone-500 uppercase">{title}</h3>
      {children}
    </div>
  )
}

export function ExtrasSection({ form }: RegistrationSectionProps) {
  const { register, formState } = form
  const errors = formState.errors

  return (
    <Section
      id="extras"
      title="Extras (optional)"
      description="Container, delivery note, seal, remarks and flags. Fill in when present."
      invalid={!!errors.containerNumber}
    >
      <div className="space-y-6">
        <Group title="Container">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Container number" error={errors.containerNumber?.message}>
              <Input className="uppercase" {...register('containerNumber')} />
            </Field>
            <Field label="Container seal">
              <Input {...register('containerSealNumber')} />
            </Field>
          </div>
        </Group>

        <Group title="Documents">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Delivery note">
              <Input {...register('deliveryNote')} />
            </Field>
            <Field label="Seal number">
              <Input {...register('sealNumber')} />
            </Field>
          </div>
        </Group>

        <Group title="Remarks">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="On the ticket">
              <Input {...register('ticketRemark')} />
            </Field>
            <Field label="On the report">
              <Input {...register('reportRemark')} />
            </Field>
            <Field label="Additional info">
              <Input {...register('additionalInfo')} />
            </Field>
          </div>
        </Group>

        <Group title="Flags">
          <div className="grid gap-2 sm:grid-cols-2">
            {FLAGS.map(([name, label]) => (
              <label key={name} className="flex items-center gap-2 text-sm text-stone-700">
                <input type="checkbox" className="size-4 accent-brand-600" {...register(name)} />
                {label}
              </label>
            ))}
          </div>
        </Group>
      </div>
    </Section>
  )
}
