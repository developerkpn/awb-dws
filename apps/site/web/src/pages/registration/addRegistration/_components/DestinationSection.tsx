import { useWatch } from 'react-hook-form'
import LookupField from '@/components/LookupField'
import { Field, Input } from '@/ui/Field'
import type { RegistrationSectionProps } from '@/types/registration'
import { Section } from './Section'

const pick = {
  shouldDirty: true,
  shouldValidate: true,
} as const

export function DestinationSection({ form }: RegistrationSectionProps) {
  const { control, setValue } = form

  const [code, name] = useWatch({
    control,
    name: ['destinationCode', 'destinationName'],
  })

  const error = form.formState.errors.destinationCode?.message

  const setDestination = (nextCode: string | null, nextName: string | null) => {
    setValue('destinationCode', nextCode ?? '', pick)
    setValue('destinationName', nextName ?? '', pick)
  }

  return (
    <Section
      id="destination"
      step={4}
      title="Destination in the plant"
      description="Where the truck unloads or loads."
      invalid={!!error}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <LookupField
          kind="destination"
          label="Destination code"
          value={code ?? ''}
          placeholder="Search a destination, e.g. REF"
          error={error}
          toOption={(row) => ({
            value: row.code,
            label: row.code,
            description: row.name ?? undefined,
          })}
          onPick={(row) => setDestination(row.code, row.name)}
          onClear={() => setDestination(null, null)}
        />
        <Field label="Destination name">
          <Input readOnly value={name ?? ''} placeholder="—" />
        </Field>
      </div>
    </Section>
  )
}
