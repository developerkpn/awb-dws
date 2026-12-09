import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcrypt'
import { MobileApiError } from '../../lib/mobile-response'
import { hashBearerToken } from '../../middlewares/token-auth'
import authRepository from './auth.repository'
import type { MobileAuthUser } from '../../types/tcs'

async function verifyUserPassword(password: string, hash: string): Promise<boolean> {
  if (/^\$2[aby]\$/.test(hash)) {
    return bcrypt.compare(password, hash)
  }

  if (/^[a-f0-9]{64}$/i.test(hash)) {
    const candidate = createHash('sha256').update(password).digest()
    const target = Buffer.from(hash, 'hex')

    return candidate.length === target.length && timingSafeEqual(candidate, target)
  }

  return false
}

export function formatAuthUser(user: MobileAuthUser) {
  return {
    user_id: user.id,
    username: user.username,
    roles: user.roles,
    assigned_roles: user.roles,
    role_labels: user.roleLabels,
  }
}

export default {
  async login(username: string, password: string) {
    const user = await authRepository.findUserByUsername(username)

    if (!user) {
      throw new MobileApiError('Invalid credentials', 401)
    }

    const valid = await verifyUserPassword(password, user.passwordHash)

    if (!valid) {
      throw new MobileApiError('Invalid credentials', 401)
    }

    if (!user.isActive) {
      throw new MobileApiError('Your account is inactive. Please contact the administrator.', 403)
    }

    await authRepository.recordLogin(user.id, user.username)

    const rawToken = randomBytes(40).toString('hex')

    await authRepository.createToken(user.id, hashBearerToken(rawToken))

    const roles: string[] = []
    const roleLabels: Record<string, string> = {}

    for (const ur of user.userRoles) {
      roles.push(ur.role.code)
      roleLabels[ur.role.code] = ur.role.label
    }

    return {
      token: rawToken,
      user: formatAuthUser({
        id: user.id,
        username: user.username,
        name: user.name,
        isActive: user.isActive,
        roles,
        roleLabels,
      }),
    }
  },
}
