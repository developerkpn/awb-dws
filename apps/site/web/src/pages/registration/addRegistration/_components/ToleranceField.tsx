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

  let hint = 'Asking SAP…'

  if (sap !== undefined)
    hint =
      value !== '' && Number(value) !== sap
        ? `Changed from SAP's ${sap}%.`
        : 'From SAP; change it if needed.'
  else if (notes.isError) hint = "SAP's tolerance could not be read; empty takes SAP's on save."

  return (
    <Field
      label="Over-delivery tolerance (%)"
      hint={hint}
      error={form.formState.errors.dos?.[index]?.overDeliveryPercent?.message}
    >
      <DecimalInput form={form} name={name} placeholder="Enter the tolerance in %" />
    </Field>
  )
}
