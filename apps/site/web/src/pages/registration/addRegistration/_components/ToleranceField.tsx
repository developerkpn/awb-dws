import { t } from '@awb/i18n'
import { useEffect, useRef } from 'react'
import { useWatch } from 'react-hook-form'
import { DecimalInput } from '@/components/DecimalInput'
import { useLoadingNotes } from '@/hooks/registration'
import { Field } from '@/ui/Field'
import type { LoadingNoteFieldProps } from '@/types/registration'

/** A JUL DO's over-delivery tolerance: SAP's value is filled in once per DO and the operator may change it. */
export function ToleranceField({ form, index, doNumber }: LoadingNoteFieldProps) {
  const name = `dos.${index}.overDeliveryPercent` as const
  const notes = useLoadingNotes(doNumber)
  const sap = notes.data?.overDeliveryPercent
  const filledFor = useRef('')

  const value =
    useWatch({
      control: form.control,
      name,
    }) ?? ''

  useEffect(() => {
    if (sap === undefined || filledFor.current === doNumber) return

    filledFor.current = doNumber

    if (!form.getValues(name))
      form.setValue(name, String(sap), {
        shouldDirty: true,
        shouldValidate: true,
      })
  }, [doNumber, form, name, sap])

  let hint = t('registration.asking_sap')

  if (sap !== undefined)
    hint =
      value !== '' && Number(value) !== sap
        ? t('registration.changed_from_saps', { sap })
        : t('registration.from_sap_change_it_if')
  else if (notes.isError) hint = t('registration.saps_tolerance_could_not_be')

  return (
    <Field
      label={t('registration.over_delivery_tolerance')}
      hint={hint}
      error={form.formState.errors.dos?.[index]?.overDeliveryPercent?.message}
    >
      <DecimalInput
        form={form}
        name={name}
        placeholder={t('registration.enter_the_tolerance_in')}
      />
    </Field>
  )
}
