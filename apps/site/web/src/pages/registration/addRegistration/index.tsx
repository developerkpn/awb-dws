import { useState } from 'react'
import { useNavigate } from 'react-router'
import { get, set, useForm, type FieldErrors, type FieldPath, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  registrationCreateInput,
  type LoadingNoteList,
  type RegistrationCreateData,
  type RegistrationCreateInput,
  type RegistrationPrefill,
  type RegistrationSettings,
} from '@awb/contracts'
import { useConfirm } from '@awb/ui'
import {
  cachedTransactionTypes,
  registrationKeys,
  serverFieldErrors,
  useCreateRegistration,
} from '@/hooks/registration'
import { DetailPage } from '@/components/DetailPage'
import { queryClient } from '@/lib/queryClient'
import { Button } from '@/ui/Button'
import { FormError } from '@/ui/Field'
import { ArrowLeft } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import { loadingNoteProblem, transactionRule } from '@/utils/registration'
import type { RegistrationOrigin, SectionId } from '@/types/registration'
import { CardSection } from './_components/CardSection'
import { emptyRegistration } from './_components/defaults'
import { ExtrasSection } from './_components/ExtrasSection'
import { LoadSection } from './_components/LoadSection'
import { OtherPartySection } from './_components/OtherPartySection'
import { SourceSection } from './_components/SourceSection'
import { SummaryPanel } from './_components/SummaryPanel'
import { TruckSection } from './_components/TruckSection'

const schemaResolver = zodResolver(registrationCreateInput)

/**
 * Rules the contract cannot check: the origin WB ticket answer, the plant's queue-ticket setting, what
 * the transaction type asks for (loading note, tanker), and a loading note open in SAP's list.
 */
const resolver: Resolver<RegistrationCreateInput, unknown, RegistrationCreateData> = async (
  values,
  context,
  options,
) => {
  const result = await schemaResolver(values, context, options)
  const errors: FieldErrors<RegistrationCreateInput> = { ...result.errors }

  if (values.hasOtherPartyWeight === undefined)
    errors.hasOtherPartyWeight = {
      type: 'required',
      message: 'Choose whether the truck brings an origin WB ticket',
    }

  const settings = queryClient.getQueryData<RegistrationSettings>(registrationKeys.settings)

  if (settings?.queueTicket === 'required' && !values.queueTicketNumber?.trim())
    errors.queueTicketNumber = {
      type: 'required',
      message: 'Enter the queue ticket number',
    }

  const types = cachedTransactionTypes()

  for (const [index, line] of (values.dos ?? []).entries()) {
    const path = `dos.${index}.loadingNoteNumber`
    const code = line.transactionCode?.toUpperCase()
    const rule = transactionRule(types, code)

    if (!line.doNumber || get(errors, path)) continue

    if (rule.requiresLoadingNote && !line.loadingNoteNumber?.trim()) {
      set(errors, path, {
        type: 'required',
        message: 'Pick the loading note of this DO',
      })

      continue
    }

    const problem = rule.requiresLoadingNote
      ? loadingNoteProblem(
          queryClient.getQueryData<LoadingNoteList>(registrationKeys.loadingNotes(line.doNumber)),
          line.loadingNoteNumber,
        )
      : null

    if (problem)
      set(errors, path, {
        type: 'sap',
        message: problem,
      })
  }

  const tankerType = (values.dos ?? [])
    .map((line) => line.transactionCode?.toUpperCase())
    .find((code) => code && transactionRule(types, code).requiresTanker)

  if (tankerType && !values.tankerNumber?.trim())
    errors.tankerNumber = {
      type: 'required',
      message: `Transaction type ${tankerType} needs the tanker number`,
    }

  return Object.keys(errors).length
    ? {
        values: {},
        errors,
      }
    : result
}

const SECTION_OF: [keyof RegistrationCreateInput, SectionId][] = [
  ['sourceCode', 'source'],
  ['queueTicketNumber', 'card'],
  ['cardNumber', 'card'],
  ['plateNumber', 'truck'],
  ['licenseNumber', 'truck'],
  ['driverPhoto', 'truck'],
  ['tankerNumber', 'truck'],
  ['dos', 'load'],
  ['qualities', 'load'],
  ['hasOtherPartyWeight', 'otherParty'],
  ['otherPartyGross', 'otherParty'],
  ['otherPartyTare', 'otherParty'],
  ['otherPartyDeduction', 'otherParty'],
  ['otherPartyReference', 'otherParty'],
  ['otherPartyWeighedAt', 'otherParty'],
  ['containerNumber', 'extras'],
]

export default function AddRegistration() {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const createMutation = useCreateRegistration()
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const [origin, setOrigin] = useState<RegistrationOrigin>('INTERCOMPANY')
  const [filled, setFilled] = useState<RegistrationPrefill | null>(null)

  const form = useForm<RegistrationCreateInput, unknown, RegistrationCreateData>({
    resolver,
    defaultValues: emptyRegistration(),
  })

  const onInvalid = (errors: FieldErrors<RegistrationCreateInput>) => {
    const first = SECTION_OF.find(([key]) => errors[key])

    if (first)
      document.getElementById(`section-${first[1]}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })
  }

  const onValid = async (data: RegistrationCreateData) => {
    setServerError(null)

    try {
      const created = await createMutation.mutateAsync(data)

      navigate('/registrations', {
        state: { created: created.number },
      })
    } catch (error) {
      for (const [key, messages] of Object.entries(serverFieldErrors(error))) {
        if (messages?.[0])
          form.setError(key as FieldPath<RegistrationCreateInput>, { message: messages[0] })
      }

      setServerError(getErrorMessage(error, 'Unable to save the registration.'))
    }
  }

  const save = () => {
    setSubmitted(true)
    void form.handleSubmit(onValid, onInvalid)()
  }

  const leave = async () => {
    if (form.formState.isDirty) {
      const ok = await confirm({
        title: 'Discard this registration?',
        description: 'Anything not saved will be lost.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        variant: 'danger',
      })

      if (!ok) return
    }

    navigate('/registrations')
  }

  return (
    <DetailPage
      title="New registration"
      subtitle="Choose the truck origin to fill the form, then work from top to bottom. Numbered sections are required; extras only when present."
      actions={
        <Button variant="ghost" onClick={() => void leave()}>
          <ArrowLeft className="size-4" />
          Back
        </Button>
      }
      alerts={
        <FormError
          message={
            serverError ??
            (submitted && Object.keys(form.formState.errors).length
              ? 'Complete the fields marked in red.'
              : null)
          }
        />
      }
      asideWidth="md"
      aside={
        <SummaryPanel
          form={form}
          submitted={submitted}
          isSaving={createMutation.isPending}
          onSave={save}
          onCancel={() => void leave()}
        />
      }
    >
      <SourceSection
        form={form}
        origin={origin}
        onOriginChange={setOrigin}
        filled={filled}
        onFilledChange={setFilled}
      />
      <CardSection form={form} />
      <TruckSection form={form} />
      <LoadSection form={form} ticket={filled?.originTicket ?? null} />
      <OtherPartySection form={form} origin={origin} ticket={filled?.originTicket ?? null} />
      <ExtrasSection form={form} />
    </DetailPage>
  )
}
