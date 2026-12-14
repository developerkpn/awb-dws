import type { Request } from 'express'
import type { Prisma, PrismaClient } from '../generated/prisma/client'

export type SiteDbClient = Prisma.TransactionClient | PrismaClient

export type FlowStageLike = Pick<
  Prisma.FlowStageGetPayload<Record<string, never>>,
  'flowCode' | 'stageCode' | 'stepOrder' | 'parallelGroup' | 'isOptional' | 'stageType'
>

export type LoadedStageRecord = Prisma.FlowStageGetPayload<Record<string, never>>

export type LoadedRegistrationWithFlow = Prisma.RegistrationGetPayload<{
  include: {
    stage: true
    holdStage: true
    weighing: true
    dos: {
      orderBy: { lineNumber: 'asc' }
    }
    flow: {
      include: {
        stages: true
      }
    }
    submissions: true
    tapRecords: true
    managerChecks: true
    labHoldDecisions: true
  }
}>

export interface TankTonnageRegistrationInput {
  id: string
  number: string
  dos: Array<{
    commodityCode: string | null
    commodityName: string | null
  }>
  weighing: {
    firstWeightKg: { toString(): string } | number | null
    secondWeightKg: { toString(): string } | number | null
    netKg: { toString(): string } | number | null
  } | null
  submissions: Array<{
    flowCode: string
    stageCode: string
    status: string
    submittedData: string | null
    submittedAt: Date
    cycleCount: number
    retryCounter: number
    stage: {
      stageCode: string
      config: string | null
    }
  }>
}

export interface MobileAuthUser {
  id: string
  username: string
  name: string
  isActive: boolean
  roles: string[]
  roleLabels: Record<string, string>
}

export interface MobileAuthenticatedRequest extends Request {
  mobileUser?: MobileAuthUser
}

export interface StageFieldConfig {
  name: string
  label?: string
  type?: string
  required?: boolean
  source?: string
  spec_min?: number | null
  spec_max?: number | null
  options?: unknown[]
}

export interface SupplierQualityConfig {
  code: string
  label?: string
}

export interface StageConfigData {
  fields?: StageFieldConfig[]
  requires_photos?: boolean
  min_photos?: number
  max_photos?: number
  photo_labels?: string[]
  two_step?: boolean
  hold_action?: string
  resample_target_stage_code?: string
  skip_decision_field?: string
  skip_stages_on_false?: string[]
  supplier_quality?: SupplierQualityConfig[]
}

export interface RegistrationStageFlags {
  skip_stages?: string[]
  is_rejected?: boolean
  manual_completion?: {
    recorded_at_utc?: string
    actor?: string
    reason?: string
    unrecorded_stages?: string[]
  }
}

export interface StationTileRejectedItem {
  wb_ticket_no: string
  plate_number: string
  stage_code: string
  remarks: string | null
  rejected_at: string | null
}

export interface StationTileItem {
  station_code: string
  station_name: string
  commodity_code: string
  commodity_name: string
  total_vehicles: number
  waiting_action: number
  completed_action: number
  registered: number
  carry_over: number
  cancelled: number
  rejected_here: number
  rejected_upstream: number
  skipped: number
  waiting: number
  completed: number
  not_arrived: number
  other: number
  identity_ok: boolean
  registered_here: number
  done_today: number
  rejected_items: StationTileRejectedItem[]
}

export interface ActiveBlacklistMatch {
  source: 'infraction' | 'master'
  infractionId: number | null
  licenseNumber: string
  driverName: string
  plateNumber: string
  gateType: string
  remarks: string | null
  blacklistedAt: Date | null
  blacklistedBy: string | null
}

export interface ManagerAttentionFlags {
  is_on_hold: boolean
  is_rejected: boolean
  cctv_failed: boolean
  has_pending_manager_check: boolean
  has_pending_readopt: boolean
}

export interface TankLabMetricItem {
  name: string
  label: string
  average: number | null
  samples: number
}

export interface TankLabQualityGroup {
  commodity: string
  metrics: TankLabMetricItem[]
}

export interface TankTonnageRow {
  tank: string
  unloading_trucks: number
  unloading_kg: number
  loading_trucks: number
  loading_kg: number
  total_kg: number
  trucks_without_weight: number
  quality: TankLabQualityGroup[]
}

export interface BeritaAcaraInput {
  baNumber: string
  formNo: string
  registrationId: string
  wbTicketNo: string
  plateNumber: string
  driverName: string
  vendorName: string
  commodityCode: string
  commodityName: string
  heldByName: string
  heldAtWib: string
  holdRemarks: string | null
  parameters: Array<{
    label: string
    value: string
    specText: string | null
    outOfSpec: boolean
  }>
  decision?: string | null
  decidedBy?: string | null
  decidedAtWib?: string | null
  decisionNote?: string | null
}
