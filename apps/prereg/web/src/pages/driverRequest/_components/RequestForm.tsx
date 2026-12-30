import { t } from '@awb/i18n'
import { useState } from 'react'
import { useForm, type FieldValues, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  Button,
  Field,
  Input,
  Select,
  FormError,
  FormSection,
  PageHeader,
  useConfirm,
} from '@awb/ui'
import { ArrowLeft, Save, AlertTriangle } from '@/ui/icons'
import { useDriverRequestPlants } from '@/hooks/driverRequest'
import { driverFormSchema, vehicleFormSchema } from './schema'
import { UploadSlot } from './UploadSlot'
import { kindNoun } from '@/utils/requestKind'
import type {
  DriverFormValues,
  DriverRequestFormProps,
  PlantFieldProps,
  RequestFormShellProps,
  VehicleFormValues,
} from '@/types/driverRequest'

function usePendingUploads() {
  const [pending, setPending] = useState<Record<string, boolean>>({})

  return {
    uploading: Object.values(pending).some(Boolean),
    onPending: (category: string, value: boolean) =>
      setPending((current) => ({
        ...current,
        [category]: value,
      })),
  }
}

function useCancel(form: UseFormReturn<FieldValues>, onCancel: () => void) {
  const confirm = useConfirm()

  return async () => {
    if (
      !form.formState.isDirty ||
      (await confirm({
        title: t('driver_request.discard_changes'),
        description: t('driver_request.any_unsaved_changes_will_be'),
        confirmLabel: t('common.discard'),
        variant: 'danger',
      }))
    )
      onCancel()
  }
}

function PlantField({ form, disabled }: PlantFieldProps) {
  const plants = useDriverRequestPlants()

  return (
    <Field
      label={t('driver_request.plant_target')}
      error={form.formState.errors.siteId?.message as string | undefined}
      hint={t('driver_request.the_plant_this_will_be')}
      required
    >
      <Select {...form.register('siteId')} disabled={disabled || plants.isLoading}>
        <option value="">
          {plants.isLoading
            ? t('driver_request.loading_plants')
            : t('driver_request.select_a_plant')}
        </option>
        {plants.data?.map((plant) => (
          <option key={plant.code} value={plant.code}>
            {plant.name}
          </option>
        ))}
      </Select>
    </Field>
  )
}

function DriverForm({ request, isSubmitting, error, onSubmit, onCancel }: DriverRequestFormProps) {
  const { uploading, onPending } = usePendingUploads()

  const form = useForm<DriverFormValues>({
    resolver: zodResolver(driverFormSchema),
    defaultValues: {
      siteId: request?.siteId ?? '',
      driverName: request?.driverName ?? '',
      driverLicenseNumber: request?.driverLicenseNumber ?? '',
      driverBirthPlace: request?.driverBirthPlace ?? '',
      driverBirthDate: request?.driverBirthDate?.slice(0, 10) ?? '',
      driverPhone: request?.driverPhone ?? '',
      driverCity: request?.driverCity ?? '',
      driverAddress: request?.driverAddress ?? '',
      driverAddress2: request?.driverAddress2 ?? '',
      driverAddress3: request?.driverAddress3 ?? '',
      driverLicensePhotoUrl: request?.driverLicensePhotoUrl ?? '',
      driverPhotoUrl: request?.driverPhotoUrl ?? '',
    },
  })

  const generic = form as unknown as UseFormReturn<FieldValues>
  const cancel = useCancel(generic, onCancel)
  const { register, formState, watch, setValue } = form
  const errors = formState.errors

  return (
    <FormShell
      kind="driver"
      request={request}
      error={error}
      isSubmitting={isSubmitting}
      uploading={uploading}
      onCancel={cancel}
      onSubmit={form.handleSubmit(async (values) => {
        if (uploading || isSubmitting) return

        await onSubmit({
          ...values,
          kind: 'DRIVER',
          driverAddress2: values.driverAddress2 || undefined,
          driverAddress3: values.driverAddress3 || undefined,
        })
      })}
    >
      <FormSection
        step="1"
        title={t('driver_request.driver_details')}
        description={t('driver_request.as_printed_on_the_driver')}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <PlantField form={generic} disabled={isSubmitting} />
          </div>
          <Field label={t('common.full_name')} error={errors.driverName?.message} required>
            <Input {...register('driverName')} maxLength={100} disabled={isSubmitting} />
          </Field>
          <Field
            label={t('driver_request.license_number_sim')}
            error={errors.driverLicenseNumber?.message}
            required
          >
            <Input {...register('driverLicenseNumber')} maxLength={25} disabled={isSubmitting} />
          </Field>
          <Field
            label={t('driver_request.place_of_birth')}
            error={errors.driverBirthPlace?.message}
            required
          >
            <Input {...register('driverBirthPlace')} maxLength={25} disabled={isSubmitting} />
          </Field>
          <Field
            label={t('driver_request.date_of_birth')}
            error={errors.driverBirthDate?.message}
            required
          >
            <Input type="date" {...register('driverBirthDate')} disabled={isSubmitting} />
          </Field>
          <Field label={t('common.phone_number')} error={errors.driverPhone?.message} required>
            <Input
              {...register('driverPhone')}
              placeholder="e.g. 08123456789"
              maxLength={30}
              disabled={isSubmitting}
            />
          </Field>
          <Field label={t('driver_request.home_city')} error={errors.driverCity?.message} required>
            <Input {...register('driverCity')} maxLength={25} disabled={isSubmitting} />
          </Field>
          <div className="space-y-3 sm:col-span-2">
            <Field
              label={t('driver_request.address_line_1')}
              error={errors.driverAddress?.message}
              required
            >
              <Input {...register('driverAddress')} maxLength={50} disabled={isSubmitting} />
            </Field>
            <Field
              label={t('driver_request.address_line_2')}
              error={errors.driverAddress2?.message}
            >
              <Input {...register('driverAddress2')} maxLength={50} disabled={isSubmitting} />
            </Field>
            <Field
              label={t('driver_request.address_line_3')}
              error={errors.driverAddress3?.message}
            >
              <Input {...register('driverAddress3')} maxLength={50} disabled={isSubmitting} />
            </Field>
          </div>
        </div>
      </FormSection>
      <FormSection
        step="2"
        title={t('common.documents')}
        description={t('driver_request.clear_photos_speed_up')}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <UploadSlot
            label={t('driver_request.driver_license_sim')}
            category="sim"
            required
            error={errors.driverLicensePhotoUrl?.message}
            disabled={isSubmitting}
            onPending={onPending}
            currentUrl={watch('driverLicensePhotoUrl')}
            onChange={(url) =>
              setValue('driverLicensePhotoUrl', url, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          />
          <UploadSlot
            label={t('common.driver_photo')}
            category="driver"
            required
            error={errors.driverPhotoUrl?.message}
            disabled={isSubmitting}
            onPending={onPending}
            currentUrl={watch('driverPhotoUrl')}
            onChange={(url) =>
              setValue('driverPhotoUrl', url, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          />
        </div>
      </FormSection>
    </FormShell>
  )
}

function VehicleForm({ request, isSubmitting, error, onSubmit, onCancel }: DriverRequestFormProps) {
  const { uploading, onPending } = usePendingUploads()

  const form = useForm<VehicleFormValues>({
    resolver: zodResolver(vehicleFormSchema),
    defaultValues: {
      siteId: request?.siteId ?? '',
      vehiclePlateNumber: request?.vehiclePlateNumber ?? '',
      vehicleStnkPhotoUrl: request?.vehicleStnkPhotoUrl ?? '',
    },
  })

  const generic = form as unknown as UseFormReturn<FieldValues>
  const cancel = useCancel(generic, onCancel)
  const { register, formState, watch, setValue } = form
  const errors = formState.errors

  return (
    <FormShell
      kind="vehicle"
      request={request}
      error={error}
      isSubmitting={isSubmitting}
      uploading={uploading}
      onCancel={cancel}
      onSubmit={form.handleSubmit(async (values) => {
        if (uploading || isSubmitting) return

        await onSubmit({
          ...values,
          kind: 'VEHICLE',
        })
      })}
    >
      <FormSection
        step="1"
        title={t('driver_request.vehicle_details')}
        description={t('driver_request.as_printed_on_the_stnk')}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <PlantField form={generic} disabled={isSubmitting} />
          </div>
          <Field
            label={t('driver_request.plate_number')}
            error={errors.vehiclePlateNumber?.message}
            required
          >
            <Input
              {...register('vehiclePlateNumber')}
              placeholder={t('driver_request.e_g_b_1234_xyz')}
              maxLength={20}
              disabled={isSubmitting}
            />
          </Field>
        </div>
      </FormSection>
      <FormSection
        step="2"
        title={t('common.documents')}
        description={t('driver_request.a_clear_stnk_photo_speeds')}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <UploadSlot
            label={t('driver_request.vehicle_registration_stnk')}
            category="stnk"
            required
            error={errors.vehicleStnkPhotoUrl?.message}
            disabled={isSubmitting}
            onPending={onPending}
            currentUrl={watch('vehicleStnkPhotoUrl')}
            onChange={(url) =>
              setValue('vehicleStnkPhotoUrl', url, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          />
        </div>
      </FormSection>
    </FormShell>
  )
}

function FormShell({
  kind,
  request,
  error,
  isSubmitting,
  uploading,
  onCancel,
  onSubmit,
  children,
}: RequestFormShellProps) {
  const isEdit = Boolean(request)
  const noun = kindNoun(kind)

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <PageHeader
          title={
            isEdit
              ? t('driver_request.revise_request', { noun })
              : t('driver_request.new_request', { noun })
          }
          subtitle={
            isEdit
              ? t('driver_request.correct_the_rejected_details')
              : t('driver_request.register_a_for_logistics_review', { noun })
          }
        />
        <Button variant="secondary" onClick={onCancel} className="gap-1.5">
          <ArrowLeft className="size-4" />
          {t('common.back')}
        </Button>
      </div>
      {request?.status === 'REJECTED' && request.rejectionReason && (
        <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-800">
          <AlertTriangle className="size-5 shrink-0 text-rose-600" />
          <div>
            <h4 className="text-sm font-semibold">{t('driver_request.rejection_reason')}</h4>
            <p className="mt-1 text-sm">{request.rejectionReason}</p>
          </div>
        </div>
      )}
      {error && <FormError message={error} />}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
        className="space-y-6"
      >
        {children}
        <div className="flex items-center justify-end gap-3 pt-4">
          <Button variant="secondary" type="button" onClick={onCancel} disabled={isSubmitting}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={isSubmitting || uploading}
            className="gap-1.5"
          >
            <Save className="size-4" />
            {isSubmitting
              ? t('driver_request.saving')
              : isEdit
                ? t('driver_request.submit_revision')
                : t('driver_request.submit_request')}
          </Button>
        </div>
      </form>
    </div>
  )
}

export default function RequestForm(props: DriverRequestFormProps) {
  return props.kind === 'DRIVER' ? <DriverForm {...props} /> : <VehicleForm {...props} />
}
