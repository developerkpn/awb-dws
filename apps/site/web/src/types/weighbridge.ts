import type { UseFormReturn } from 'react-hook-form'
import type {
  SortDirection,
  TruckOnScale,
  WeighbridgeCamera,
  WeighingQueueItem,
  WeighingQueueSortField,
  WeighingSecondData,
  WeighingSecondInput,
  WeighingStep,
} from '@awb/contracts'

export interface WeighingQueueParams {
  step: WeighingStep
  page: number
  limit: number
  search?: string
  from?: string
  to?: string
  sortBy: WeighingQueueSortField
  sortDirection: SortDirection
}

export interface QueueCellProps {
  row: WeighingQueueItem
  now: number
}

/** The weight-transaction form; the first weight sends the same fields without QC. */
export type WeighForm = UseFormReturn<WeighingSecondInput, unknown, WeighingSecondData>

export interface StepTabsProps {
  step: WeighingStep
  counts: Record<WeighingStep, number> | undefined
  onChange: (step: WeighingStep) => void
}

export interface PcWeighbridgeProps {
  weighbridge: string | null
  pcIp: string
}

export interface CctvTileProps {
  weighbridge: string
  camera: WeighbridgeCamera
  /** The side this truck enters from for its weighing. */
  isTruckSide: boolean
}

export interface TruckOnScaleProps {
  weighbridge: string
  truck: TruckOnScale
  now: number
}
