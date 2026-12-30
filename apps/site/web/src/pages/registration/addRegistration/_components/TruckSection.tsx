import { useState } from 'react'
import { Controller, useWatch } from 'react-hook-form'
import LookupField from '@/components/LookupField'
import { useTransactionTypes } from '@/hooks/registration'
import { Field, Input } from '@/ui/Field'
import { transactionRule } from '@/utils/registration'
import type { RegistrationSectionProps } from '@/types/registration'
import { ChoiceGroup } from './ChoiceGroup'
import { WEIGHING_TYPE_OPTIONS } from './defaults'
import { DriverPhotoField } from './DriverPhotoField'
import { Reveal } from './Reveal'
import { Section } from './Section'

const pick = {
  shouldDirty: true,
  shouldValidate: true,
} as const

export function TruckSection({ form }: RegistrationSectionProps) {
  const { control, formState, getValues, setValue } = form
  const errors = formState.errors
  const [tanker, setTanker] = useState(() => !!getValues('tankerNumber'))

  const [plate, license, driverName, transporterCode, transporterName, tankerNumber] = useWatch({
    control,
    name: [
      'plateNumber',
      'licenseNumber',
      'driverName',
      'transporterCode',
      'transporterName',
      'tankerNumber',
    ],
  })

  const types = useTransactionTypes()

  const dos =
    useWatch({
      control,
      name: 'dos',
    }) ?? []

  const tankerType = dos
    .map((line) => line.transactionCode?.toUpperCase())
    .find((code) => code && transactionRule(types, code).requiresTanker)

  const setTransporter = (code: string | null, name: string | null) => {
    setValue('transporterCode', code ?? '', pick)
    setValue('transporterName', name ?? '', pick)
  }

  return (
    <Section
      id="truck"
      step={2}
      title="Truck & driver"
      description="Pick the truck and the driver from the SAP masters, and photograph the driver."
      invalid={
        !!errors.plateNumber ||
        !!errors.licenseNumber ||
        !!errors.driverPhoto ||
        !!errors.transporterCode
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <LookupField
            kind="vehicle"
            label="Truck plate"
            required
            value={plate ?? ''}
            placeholder="Search a plate, e.g. KB 1234 AB"
            error={errors.plateNumber?.message}
            toOption={(row) => ({
              value: row.plateNumber,
              label: row.plateNumber,
              description:
                [
                  row.transporterCode,
                  row.transporterName,
                  row.tankerNumber && `Tanker ${row.tankerNumber}`,
                ]
                  .filter(Boolean)
                  .join(' · ') || undefined,
            })}
            onPick={(row) => {
              setValue('plateNumber', row.plateNumber, pick)

              // The transporter on a staging ticket stays; the truck master only fills an empty one.
              const fromTicket =
                getValues('source') === 'UPSTREAM' && !!getValues('transporterCode')

              if (row.transporterCode && !fromTicket)
                setTransporter(row.transporterCode, row.transporterName)

              if (row.tankerNumber) {
                setValue('tankerNumber', row.tankerNumber, pick)
                setTanker(true)
              }
            }}
          />
        </div>
        <LookupField
          kind="driver"
          label="Driver licence (SIM)"
          required
          value={license ?? ''}
          placeholder="Search a licence number or name"
          error={errors.licenseNumber?.message}
          toOption={(row) => ({
            value: row.licenseNumber,
            label: row.licenseNumber,
            description: row.name,
          })}
          onPick={(row) => {
            setValue('licenseNumber', row.licenseNumber, pick)
            setValue('driverName', row.name, pick)
          }}
          onClear={() => {
            setValue('licenseNumber', '', pick)
            setValue('driverName', '', pick)
          }}
        />
        <Field label="Driver name">
          <Input readOnly value={driverName ?? ''} placeholder="—" />
        </Field>
        <div className="sm:col-span-2">
          <DriverPhotoField form={form} />
        </div>
        <LookupField
          kind="transporter"
          label="Transporter code"
          value={transporterCode ?? ''}
          placeholder="Search a transporter"
          error={errors.transporterCode?.message}
          toOption={(row) => ({
            value: row.code,
            label: row.code,
            description: row.name,
          })}
          onPick={(row) => setTransporter(row.code, row.name)}
          onClear={() => setTransporter(null, null)}
        />
        <Field label="Transporter name">
          <Input readOnly value={transporterName ?? ''} placeholder="—" />
        </Field>
      </div>

      <div className="mt-5 space-y-2">
        <p className="text-sm font-medium text-stone-700">Weighing</p>
        <Controller
          control={control}
          name="weighingType"
          render={({ field }) => (
            <ChoiceGroup
              label="Weighing"
              value={field.value}
              options={WEIGHING_TYPE_OPTIONS}
              onChange={field.onChange}
            />
          )}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-start gap-4">
        <Reveal label="Tanker truck" open={tanker || !!tankerType} onOpen={() => setTanker(true)}>
          <div className="w-full sm:w-72">
            <LookupField
              kind="tanker"
              label="Tanker number"
              required={!!tankerType}
              hint={tankerType ? `Transaction type ${tankerType} needs a tanker.` : undefined}
              value={tankerNumber ?? ''}
              placeholder="Search a tanker"
              error={errors.tankerNumber?.message}
              toOption={(row) => ({
                value: row.number,
                label: row.number,
                description:
                  [row.capacityKg && `${row.capacityKg} kg`, row.truckNumber]
                    .filter(Boolean)
                    .join(' · ') || undefined,
              })}
              onPick={(row) => setValue('tankerNumber', row.number, pick)}
              onClear={() => setValue('tankerNumber', '', pick)}
            />
          </div>
        </Reveal>
      </div>
    </Section>
  )
}
