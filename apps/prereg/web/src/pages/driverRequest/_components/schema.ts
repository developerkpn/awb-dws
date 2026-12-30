import { t } from '@awb/i18n'
import { z } from 'zod'

const required = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, t('driver_request.is_required', { label }))
    .max(max, t('driver_request.maximum_characters', { max }))

const document = (label: string) => z.string().min(1, t('driver_request.upload_the', { label }))

// Lengths follow the SAP columns the request is sent to.
export const driverFormSchema = z.object({
  siteId: z.string().min(1, t('driver_request.plant_is_required')),
  driverName: required(t('common.full_name'), 100),
  driverLicenseNumber: required(t('driver_request.license_number'), 25),
  driverBirthPlace: required(t('driver_request.place_of_birth'), 25),
  driverBirthDate: z.string().min(1, t('driver_request.date_of_birth_is_required')),
  driverPhone: required(t('common.phone_number'), 30),
  driverCity: required(t('driver_request.home_city'), 25),
  driverAddress: required(t('common.address'), 50),
  driverAddress2: z.string().trim().max(50, t('driver_request.maximum_50_characters')).optional(),
  driverAddress3: z.string().trim().max(50, t('driver_request.maximum_50_characters')).optional(),
  driverLicensePhotoUrl: document(t('driver_request.license_photo_2')),
  driverPhotoUrl: document(t('driver_request.driver_photo')),
})

export const vehicleFormSchema = z.object({
  siteId: z.string().min(1, t('driver_request.plant_is_required')),
  vehiclePlateNumber: required(t('driver_request.plate_number'), 20),
  vehicleStnkPhotoUrl: document(t('driver_request.stnk_photo')),
})
