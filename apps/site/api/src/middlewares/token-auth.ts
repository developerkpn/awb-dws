import { createHash } from 'node:crypto'
import type { NextFunction, Response } from 'express'
import { sendMobileError } from '../lib/mobile-response'
import authRepository from '../modules/auth/auth.repository'
import type { MobileAuthenticatedRequest } from '../types/tcs'

export function hashBearerToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function extractBearerToken(req: MobileAuthenticatedRequest): string | null {
  const header = req.headers.authorization

  if (!header || !header.startsWith('Bearer ')) {
    return null
  }

  const token = header.slice(7).trim()

  return token.length > 0 ? token : null
}

/** Authenticates mobile/operator requests against `mst_auth_token` + `mst_user`. */
export async function requireMobileToken(
  req: MobileAuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req)

  if (!token) {
    sendMobileError(res, 401, 'Unauthenticated')

    return
  }

  const record = await authRepository.findTokenWithUser(hashBearerToken(token))

  if (!record || !record.user.isActive || (record.expiresAt && record.expiresAt < new Date())) {
    sendMobileError(res, 401, 'Unauthenticated')

    return
  }

  await authRepository.touchToken(record.id)

  const roleLabels: Record<string, string> = {}
  const roles: string[] = []

  for (const ur of record.user.userRoles) {
    roles.push(ur.role.code)
    roleLabels[ur.role.code] = ur.role.label
  }

  req.mobileUser = {
    id: record.user.id,
    username: record.user.username,
    name: record.user.name,
    isActive: record.user.isActive,
    roles,
    roleLabels,
  }

  next()
}
