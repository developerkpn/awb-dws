import { createHash } from 'node:crypto'
import type { NextFunction, Response } from 'express'
import { env } from '../config/env'
import { sendMobileError } from '../lib/mobile-response'
import authRepository from '../modules/auth/auth.repository'
import { buildMobileAuthUser } from '../modules/auth/auth.service'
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

/** Authenticates mobile/operator requests against `sys_auth_session` + `mst_user`. */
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

  const tokenDigest = hashBearerToken(token)
  const record = await authRepository.findSessionWithRoles(tokenDigest)

  if (
    !record ||
    record.kind !== 'mobile' ||
    !record.user.isActive ||
    record.expiresAt <= new Date() ||
    record.lastSeenAt.getTime() < Date.now() - env.SESSION_IDLE_MINUTES * 60_000
  ) {
    if (record) {
      await authRepository.removeSession(tokenDigest)
    }

    sendMobileError(res, 401, 'Unauthenticated')

    return
  }

  if (record.lastSeenAt.getTime() < Date.now() - 60_000) {
    await authRepository.touch(record.id)
  }

  req.mobileUser = buildMobileAuthUser(record.user)

  next()
}
