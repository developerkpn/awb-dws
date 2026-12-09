import { transactionType } from '@awb/contracts'
import { z } from 'zod'

export const createRegistrationSchema = z
  .object({
    license_number: z.string().trim().min(1).optional(),
    license_no: z.string().trim().min(1).optional(),
    sim_number: z.string().trim().min(1).optional(),
    driver_name: z.string().trim().min(1, 'The driver_name field is required.'),
    plate_number: z.string().trim().min(1).optional(),
    truck_number: z.string().trim().min(1).optional(),
    commodity_code: z.string().trim().min(1, 'The commodity_code field is required.'),
    transaction_type: transactionType,
    transaction_code: z.string().trim().optional().nullable(),
    wb_ticket_no: z.string().trim().optional().nullable(),
    do_wb_number: z.string().trim().optional().nullable(),
    card_no: z.string().trim().optional().nullable(),
    transporter_code: z.string().trim().optional().nullable(),
    transporter_name: z.string().trim().optional().nullable(),
    vendor_code: z.string().trim().optional().nullable(),
    vendor_name: z.string().trim().optional().nullable(),
    origin_estate: z.string().trim().optional().nullable(),
    contract_no: z.string().trim().optional().nullable(),
    tonase_kebun: z.coerce.number().nonnegative().optional().nullable(),
  })
  .superRefine((val, ctx) => {
    const license = val.license_number ?? val.license_no ?? val.sim_number

    if (!license) {
      ctx.addIssue({
        code: 'custom',
        message: 'The license_number field is required.',
        path: ['license_number'],
      })
    }

    const plate = val.plate_number ?? val.truck_number

    if (!plate) {
      ctx.addIssue({
        code: 'custom',
        message: 'The plate_number field is required.',
        path: ['plate_number'],
      })
    }
  })
