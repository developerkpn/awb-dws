import { MobileApiError } from './mobile-response'
import type { MobileAuthUser } from '../types/tcs'

export const UNSCOPED_MANAGER_ROLES = ['manager', 'admin'] as const
export const READ_ONLY_MANAGER_ROLES = ['ho_manager'] as const

export const MANAGER_STAGE_SCOPES: Record<string, string[]> = {
  manager_wb: ['wb_in', 'wb_out'],
  manager_qc: ['sampling', 'lab'],
  manager_unloading: ['unloading', 'loading'],
}

export const ALL_MANAGER_ROLES = [
  ...UNSCOPED_MANAGER_ROLES,
  ...READ_ONLY_MANAGER_ROLES,
  ...Object.keys(MANAGER_STAGE_SCOPES),
]

export function isManagerUser(user: MobileAuthUser | undefined): boolean {
  if (!user) {
    return false
  }

  return user.roles.some((role) => ALL_MANAGER_ROLES.includes(role))
}

export function assertManagerUser(user: MobileAuthUser | undefined): MobileAuthUser {
  if (!user || !isManagerUser(user)) {
    throw new MobileApiError('Access denied. Manager role required.', 403)
  }

  return user
}

/** Null = unrestricted (manager/admin/ho_manager). Otherwise list of stage codes allowed. */
export function allowedStagesForManager(roles: string[]): string[] | null {
  if (
    roles.some(
      (role) =>
        UNSCOPED_MANAGER_ROLES.includes(role as (typeof UNSCOPED_MANAGER_ROLES)[number]) ||
        READ_ONLY_MANAGER_ROLES.includes(role as (typeof READ_ONLY_MANAGER_ROLES)[number]),
    )
  ) {
    return null
  }

  const allowed: string[] = []

  for (const [role, stageCodes] of Object.entries(MANAGER_STAGE_SCOPES)) {
    if (roles.includes(role)) {
      allowed.push(...stageCodes)
    }
  }

  return [...new Set(allowed)]
}
