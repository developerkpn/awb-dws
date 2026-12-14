import type { FlowStageLike, StageConfigData, RegistrationStageFlags } from '../types/tcs'
import { safeJsonParse } from './mobile-response'

export const TERMINAL_STATUSES = ['COMPLETED', 'REJECTED', 'CANCELLED'] as const

export const IN_FLIGHT_EXCLUDED_STATUSES = [
  'ON_HOLD',
  'RANDOM_CHECK',
  'REJECTED',
  'COMPLETED',
  'CANCELLED',
] as const

export function toTcsStatus(status: string): string {
  return status.trim().toLowerCase()
}

export function fromTcsStatus(status: string): string {
  return status.trim().toUpperCase()
}

export function presentTcsRegistStatus(status: string, stageCode: string): string {
  const upper = status.trim().toUpperCase()

  if (upper === 'ACTIVE' && (stageCode === 'wb_in' || stageCode === 'wb_out')) {
    return stageCode
  }

  return upper.toLowerCase()
}

export function decimalToNumber(
  value: { toString(): string } | number | null | undefined,
): number | null {
  if (value === null || value === undefined) {
    return null
  }

  const parsed = Number(value)

  return Number.isFinite(parsed) ? parsed : null
}

export function primaryDoOf<
  T extends {
    commodityCode?: string | null
    commodityName?: string | null
    transactionCode?: string | null
    relationCode?: string | null
    relationName?: string | null
    estate?: string | null
    contractNumber?: string | null
    doNumber?: string | null
  },
>(dos: T[]): T | null {
  return dos[0] ?? null
}

export function isSameStage(
  a: { flowCode: string; stageCode: string },
  b: { flowCode: string; stageCode: string },
): boolean {
  return a.flowCode === b.flowCode && a.stageCode === b.stageCode
}

export const PRESENCE_TAP_TYPES = ['IN', 'STATION'] as const

export const BROAD_STATION_ROLES: Record<string, string[]> = {
  sampling: ['sampling_operator', 'sample_operator'],
  lab: ['lab_operator'],
  loading: ['loading_operator'],
  unloading: ['loading_operator'],
  inspection: ['sampling_operator', 'sample_operator'],
}

export const MERGED_STATION_CODES: Record<string, string[]> = {
  loading: ['loading', 'unloading'],
}

export function stageCodesForStation(stationCode: string): string[] {
  return MERGED_STATION_CODES[stationCode] ?? [stationCode]
}

export function canUserAccessStationCommodity(
  roles: string[],
  stationCode: string,
  commodityCode: string,
): boolean {
  if (roles.includes('admin')) {
    return true
  }

  const genericRoles = BROAD_STATION_ROLES[stationCode] ?? []

  if (genericRoles.length === 0) {
    return false
  }

  if (genericRoles.some((r) => roles.includes(r))) {
    return true
  }

  const upper = commodityCode.toUpperCase()
  const lower = commodityCode.toLowerCase()

  return genericRoles.some(
    (r) => roles.includes(`${r}_${lower}`) || roles.includes(`${r}_${upper}`),
  )
}

export function grantingStationRole(
  roles: string[],
  stationCode: string,
  commodityCode: string,
): string | null {
  if (!canUserAccessStationCommodity(roles, stationCode, commodityCode)) {
    return null
  }

  const genericRoles = BROAD_STATION_ROLES[stationCode] ?? []
  const lower = commodityCode.toLowerCase()

  for (const base of genericRoles) {
    if (roles.includes(`${base}_${lower}`)) {
      return `${base}_${lower}`
    }

    if (roles.includes(base)) {
      return base
    }
  }

  return roles.includes('admin') ? 'admin' : null
}

export function isRegistrationActive(status: string): boolean {
  return !IN_FLIGHT_EXCLUDED_STATUSES.includes(
    status.trim().toUpperCase() as (typeof IN_FLIGHT_EXCLUDED_STATUSES)[number],
  )
}

export function isRegistrationInFlight(status: string): boolean {
  const upper = status.trim().toUpperCase()

  return isRegistrationActive(upper) || upper === 'ON_HOLD' || upper === 'RANDOM_CHECK'
}

export function parseStageConfig(raw: string | null | undefined): StageConfigData {
  return safeJsonParse<StageConfigData>(raw, {})
}

export function parseStageFlags(raw: string | null | undefined): RegistrationStageFlags {
  return safeJsonParse<RegistrationStageFlags>(raw, {})
}

export function skippedStageCodesFromFlags(raw: string | null | undefined): string[] {
  const flags = parseStageFlags(raw)

  return Array.isArray(flags.skip_stages) ? flags.skip_stages.map(String) : []
}

export function resolvePivotStepOrder(stages: FlowStageLike[], stage: FlowStageLike): number {
  if (!stage.parallelGroup) {
    return stage.stepOrder
  }

  const groupSteps = stages
    .filter((s) => s.parallelGroup === stage.parallelGroup)
    .map((s) => s.stepOrder)

  return groupSteps.length > 0 ? Math.min(...groupSteps) : stage.stepOrder
}

export function resolveCurrentStage<T extends FlowStageLike>(
  stages: T[],
  stageCode: string,
): T | null {
  return stages.find((s) => s.stageCode === stageCode) ?? null
}

export function resolveCurrentStepOrder<T extends FlowStageLike>(
  stages: T[],
  stageCode: string,
): number {
  return resolveCurrentStage(stages, stageCode)?.stepOrder ?? 1
}

export function resolveNextEffectiveStage<T extends FlowStageLike>(
  stages: T[],
  currentStageCode: string,
  skippedStageCodes: string[],
): T | null {
  const sorted = [...stages].sort((a, b) => a.stepOrder - b.stepOrder)
  const current = resolveCurrentStage(sorted, currentStageCode)
  const currentStep = current?.stepOrder ?? 0
  const currentGroup = current?.parallelGroup

  for (const stage of sorted) {
    if (stage.stepOrder <= currentStep) {
      continue
    }

    if (currentGroup && stage.parallelGroup === currentGroup) {
      continue
    }

    if (stage.isOptional && skippedStageCodes.includes(stage.stageCode)) {
      continue
    }

    return stage
  }

  return null
}
