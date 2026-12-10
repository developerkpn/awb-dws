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

      setServerError(getErrorMessage(error, 'Unable to save the correction.'))
    }
  }

  return (
    <Modal title={`Correct ${ticket.weighingNumber}`} size="lg" onClose={onClose}>
      <form className="space-y-4" onSubmit={(event) => void form.handleSubmit(onValid)(event)}>
        <p className="text-sm text-stone-600">
          Weights cannot be changed here. Every correction is kept with its reason.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Report Date" required error={errors.reportDate?.message}>
            <Input type="date" {...form.register('reportDate')} />
          </Field>
          <Field label="Delivery Note" error={errors.deliveryNote?.message}>
            <Input maxLength={50} {...form.register('deliveryNote')} />
          </Field>
          <Field label="Seal" error={errors.sealNumber?.message}>
            <Input maxLength={100} {...form.register('sealNumber')} />
          </Field>
          <Field label="Additional Info" error={errors.additionalInfo?.message}>
            <Input maxLength={250} {...form.register('additionalInfo')} />
          </Field>
          <Field label="Remark for Ticket" error={errors.ticketRemark?.message}>
            <Input maxLength={250} {...form.register('ticketRemark')} />
          </Field>
          <Field label="Remark for Report" error={errors.reportRemark?.message}>
            <Input maxLength={250} {...form.register('reportRemark')} />
          </Field>
        </div>
        <Field label="Reason" required error={errors.reason?.message}>
          <Textarea
            rows={2}
            maxLength={500}
            placeholder="e.g. REVISI SURAT JALAN"
            {...form.register('reason')}
          />
        </Field>
        <FormError message={serverError} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={correct.isPending}>
            Save correction
          </Button>
        </div>
      </form>
    </Modal>
  )
}
