import { t } from '@awb/i18n'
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
      title={t('registration.extras_optional')}
      description={t('registration.container_delivery_note_seal')}
      invalid={!!errors.containerNumber}
    >
      <div className="space-y-6">
        <Group title={t('registration.container')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('registration.container_number')}
              error={errors.containerNumber?.message}
            >
              <Input
                className="uppercase placeholder:normal-case"
                placeholder={t('registration.enter_the_container_number')}
                {...register('containerNumber')}
              />
            </Field>
            <Field label={t('registration.container_seal')}>
              <Input
                placeholder={t('registration.enter_the_container_seal')}
                {...register('containerSealNumber')}
              />
            </Field>
          </div>
        </Group>

        <Group title={t('common.documents')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('common.delivery_note')}>
              <Input
                placeholder={t('registration.enter_the_delivery_note_number')}
                {...register('deliveryNote')}
              />
            </Field>
            <Field label={t('registration.seal_number')}>
              <Input
                placeholder={t('registration.enter_the_seal_number')}
                {...register('sealNumber')}
              />
            </Field>
          </div>
        </Group>

        <Group title={t('registration.remarks')}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('registration.on_the_ticket')}>
              <Input
                placeholder={t('registration.remark_printed_on_the_ticket')}
                {...register('ticketRemark')}
              />
            </Field>
            <Field label={t('registration.on_the_report')}>
              <Input
                placeholder={t('registration.remark_shown_on_the_report')}
                {...register('reportRemark')}
              />
            </Field>
            <Field label={t('common.additional_info')}>
              <Input
                placeholder={t('registration.enter_any_additional_info')}
                {...register('additionalInfo')}
              />
            </Field>
          </div>
        </Group>
      </div>
    </Section>
  )
}
