import type { NextFunction, Response } from 'express'
import { sendMobileError } from '../lib/mobile-response'
import type { MobileAuthenticatedRequest } from '../types/tcs'

const READ_ONLY_ROLES = new Set(['ho_manager'])
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Blocks write requests for read-only monitoring accounts (`ho_manager` only). */
export function ensureNotReadOnly(
  req: MobileAuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next()

    return
  }

  const user = req.mobileUser

  if (!user) {
    next()

    return
  }

  const normalized = user.roles.map((r) => r.trim().toLowerCase()).filter(Boolean)

  const isReadOnly =
    normalized.some((r) => READ_ONLY_ROLES.has(r)) &&
    normalized.every((r) => READ_ONLY_ROLES.has(r))

  if (!isReadOnly) {
    next()

    return
  }

  sendMobileError(res, 403, 'Akun ini hanya untuk pemantauan — tidak bisa mengubah data.')
}
