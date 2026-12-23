import { Field, Input } from '@/ui/Field'
import type { GroupProps, RegistrationSectionProps } from '@/types/registration'
import { Section } from './Section'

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
      description="Container, delivery note, seal and remarks. Fill in when present."
      invalid={!!errors.containerNumber}
    >
      <div className="space-y-6">
        <Group title="Container">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Container number" error={errors.containerNumber?.message}>
              <Input
                className="uppercase placeholder:normal-case"
                placeholder="Enter the container number"
                {...register('containerNumber')}
              />
            </Field>
            <Field label="Container seal">
              <Input placeholder="Enter the container seal" {...register('containerSealNumber')} />
            </Field>
          </div>
        </Group>

        <Group title="Documents">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Delivery note">
              <Input placeholder="Enter the delivery note number" {...register('deliveryNote')} />
            </Field>
            <Field label="Seal number">
              <Input placeholder="Enter the seal number" {...register('sealNumber')} />
            </Field>
          </div>
        </Group>

        <Group title="Remarks">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="On the ticket">
              <Input placeholder="Remark printed on the ticket" {...register('ticketRemark')} />
            </Field>
            <Field label="On the report">
              <Input placeholder="Remark shown on the report" {...register('reportRemark')} />
            </Field>
            <Field label="Additional info">
              <Input placeholder="Enter any additional info" {...register('additionalInfo')} />
            </Field>
          </div>
        </Group>
      </div>
    </Section>
  )
}
