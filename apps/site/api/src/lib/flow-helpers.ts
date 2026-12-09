import type { FlowStageLike, StageConfigData, RegistrationStageFlags } from '../types/tcs'
import { safeJsonParse } from './mobile-response'

export const TERMINAL_STATUSES = ['completed', 'rejected', 'cancelled'] as const

export const IN_FLIGHT_EXCLUDED_STATUSES = [
  'on_hold',
  'random_check',
  'rejected',
  'completed',
  'cancelled',
] as const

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

export function isRegistrationActive(registStatus: string): boolean {
  return !IN_FLIGHT_EXCLUDED_STATUSES.includes(
    registStatus as (typeof IN_FLIGHT_EXCLUDED_STATUSES)[number],
  )
}

export function isRegistrationInFlight(registStatus: string): boolean {
  return (
    isRegistrationActive(registStatus) ||
    registStatus === 'on_hold' ||
    registStatus === 'random_check'
  )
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
  currentStageIndex: number,
): T | null {
  return stages.find((s) => s.stepOrder === currentStageIndex) ?? null
}

export function resolveNextEffectiveStage<T extends FlowStageLike>(
  stages: T[],
  currentStageIndex: number,
  skippedStageCodes: string[],
): T | null {
  const sorted = [...stages].sort((a, b) => a.stepOrder - b.stepOrder)
  const current = resolveCurrentStage(sorted, currentStageIndex)
  const currentGroup = current?.parallelGroup

  for (const stage of sorted) {
    if (stage.stepOrder <= currentStageIndex) {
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
