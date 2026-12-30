import { t } from '@awb/i18n'
import { useState } from 'react'
import { useForm, type FieldPath } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  weighingCorrectionInput,
  type WeighingCorrectionData,
  type WeighingCorrectionInput,
  type WeighingTicket,
} from '@awb/contracts'
import { serverFieldErrors } from '@/hooks/registration'
import { useCorrectWeighing } from '@/hooks/weighbridge'
import { Button } from '@/ui/Button'
import { Field, FormError, Input, Textarea } from '@/ui/Field'
import { Modal } from '@/ui/Modal'
import { getErrorMessage } from '@/utils/errorHandler'

/** Corrects the header after the second weight; the weights stay as weighed. */
export function CorrectionModal({
  ticket,
  onClose,
  onSaved,
}: {
  ticket: WeighingTicket
  onClose: () => void
  onSaved: () => void
}) {
  const correct = useCorrectWeighing(ticket.registrationId)
  const [serverError, setServerError] = useState<string | null>(null)

  const form = useForm<WeighingCorrectionInput, unknown, WeighingCorrectionData>({
    resolver: zodResolver(weighingCorrectionInput),
    defaultValues: {
      ...ticket.details,
      reason: '',
    },
  })

  const errors = form.formState.errors

  const onValid = async (values: WeighingCorrectionData) => {
    setServerError(null)

    try {
      await correct.mutateAsync(values)
      onSaved()
    } catch (error) {
      for (const [key, messages] of Object.entries(serverFieldErrors(error))) {
        if (messages?.[0])
          form.setError(key as FieldPath<WeighingCorrectionInput>, { message: messages[0] })
      }

      setServerError(getErrorMessage(error, t('weighbridge.unable_to_save_the_correction')))
    }
  }

  return (
    <Modal
      title={t('weighbridge.correct_with_weighing_number', {
        weighingNumber: ticket.weighingNumber,
      })}
      size="lg"
      onClose={onClose}
    >
      <form className="space-y-4" onSubmit={(event) => void form.handleSubmit(onValid)(event)}>
        <p className="text-sm text-stone-600">{t('weighbridge.weights_cannot_be_changed_here')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('common.report_date')} required error={errors.reportDate?.message}>
            <Input type="date" {...form.register('reportDate')} />
          </Field>
          <Field label={t('common.delivery_note_2')} error={errors.deliveryNote?.message}>
            <Input maxLength={50} {...form.register('deliveryNote')} />
          </Field>
          <Field label={t('weighbridge.seal')} error={errors.sealNumber?.message}>
            <Input maxLength={100} {...form.register('sealNumber')} />
          </Field>
          <Field label={t('common.additional_info_2')} error={errors.additionalInfo?.message}>
            <Input maxLength={250} {...form.register('additionalInfo')} />
          </Field>
          <Field label={t('weighbridge.remark_for_ticket')} error={errors.ticketRemark?.message}>
            <Input maxLength={250} {...form.register('ticketRemark')} />
          </Field>
          <Field label={t('weighbridge.remark_for_report')} error={errors.reportRemark?.message}>
            <Input maxLength={250} {...form.register('reportRemark')} />
          </Field>
        </div>
        <Field label={t('common.reason')} required error={errors.reason?.message}>
          <Textarea
            rows={2}
            maxLength={500}
            placeholder={t('weighbridge.e_g_revisi_surat_jalan')}
            {...form.register('reason')}
          />
        </Field>
        <FormError message={serverError} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" isLoading={correct.isPending}>
            {t('weighbridge.save_correction')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
