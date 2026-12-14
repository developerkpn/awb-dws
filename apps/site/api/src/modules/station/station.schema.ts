import { z } from 'zod'

export const stationCodeParamSchema = z.object({
  stationCode: z.string().trim().min(1),
})

export const stationVehiclesQuerySchema = z.object({
  commodity: z.string().trim().min(1, 'commodity query param required'),
  show_completed: z.enum(['true', 'false', '1', '0']).optional(),
})

export const stationConfigQuerySchema = z.object({
  commodity: z.string().trim().min(1, 'commodity query param required'),
  registration_id: z.uuid().optional(),
})

export const tankTonnageQuerySchema = z.object({
  commodity: z.string().trim().min(1, 'commodity query param required'),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'from/to must be YYYY-MM-DD')
    .optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'from/to must be YYYY-MM-DD')
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'from/to must be YYYY-MM-DD')
    .optional(),
})

export const supplierInfoQuerySchema = z.object({
  commodity: z.string().trim().min(1, 'commodity and ticket query params required'),
  ticket: z.string().trim().min(1, 'commodity and ticket query params required'),
})
