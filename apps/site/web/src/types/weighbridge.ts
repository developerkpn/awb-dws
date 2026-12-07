import type { UseFormReturn } from 'react-hook-form'
import type { WeighingSecondData, WeighingSecondInput } from '@awb/contracts'

/** The weight-transaction form; the first weight sends the same fields without QC. */
export type WeighForm = UseFormReturn<WeighingSecondInput, unknown, WeighingSecondData>

/** Tabs under the weight-transaction form, as in WB.NET. */
export type WeighTab = 'dos' | 'general' | 'deduction' | 'qc'
