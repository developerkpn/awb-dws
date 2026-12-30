import { t } from '@awb/i18n'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { CustomError } from '@awb/server-core'
import {
  operatorRoles,
  operatorSession,
  type AccountLanguageInput,
  type OperatorLoginData,
  type OperatorSession,
} from '@awb/contracts'
import { env } from '../../config/env'
import type { User } from '../../generated/prisma/client'
import { MobileApiError } from '../../lib/mobile-response'
import { hashPassword, verifyPassword } from '../../lib/password'
import { consumeAttempt } from '../../lib/rate-limit'
import type { MobileAuthUser } from '../../types/tcs'
import repository from './auth.repository'

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')

// Unknown usernames still pay for one bcrypt comparison, so timing does not reveal them.
const dummyHash = hashPassword(randomBytes(32).toString('hex'))

const isConsoleUser = (user: User) =>
  user.isActive && (operatorRoles as readonly string[]).includes(user.role)

const present = (user: User): OperatorSession =>
  operatorSession.parse({
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    language: user.language,
  })

async function verifyPasswordOrLegacy(password: string, storedHash: string): Promise<boolean> {
  if (/^\$2[aby]\$/.test(storedHash)) {
    return verifyPassword(password, storedHash)
  }

  if (/^[a-f0-9]{64}$/i.test(storedHash)) {
    const candidate = createHash('sha256').update(password).digest()
    const target = Buffer.from(storedHash, 'hex')

    return candidate.length === target.length && timingSafeEqual(candidate, target)
  }

  return false
}

export function buildMobileAuthUser(user: {
  id: string
  username: string
  name: string
  role: string
  isActive: boolean
  userRoles: Array<{ role: { code: string; label: string } }>
}): MobileAuthUser {
  const roles: string[] = []
  const roleLabels: Record<string, string> = {}

  for (const ur of user.userRoles) {
    roles.push(ur.role.code)
    roleLabels[ur.role.code] = ur.role.label
  }

  if (roles.length === 0 && user.role) {
    const fallbackCode = user.role.trim().toLowerCase()

    if (fallbackCode) {
      roles.push(fallbackCode)
      roleLabels[fallbackCode] = user.role
    }
  }

  return {
    id: user.id,
    username: user.username,
    name: user.name,
    isActive: user.isActive,
    roles,
    roleLabels,
  }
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
  async login(input: OperatorLoginData, ip: string) {
    const attempts = [
      consumeAttempt(`ip:${ip}`) > 100,
      consumeAttempt(`account:${input.username.toLowerCase()}`) > 20,
    ]

    if (attempts.some(Boolean)) {
      throw new CustomError(t('auth.too_many_login_attempts_try'), 429)
    }

    const user = await repository.findUser(input.username)
    const valid = await verifyPassword(input.password, user?.passwordHash ?? (await dummyHash))

    if (!user || !valid || !isConsoleUser(user)) {
      throw new CustomError(t('auth.invalid_username_or_password'), 401)
    }

    const token = randomBytes(32).toString('base64url')

    const lifetime = input.rememberMe
      ? env.SESSION_REMEMBER_DAYS * 86_400_000
      : env.SESSION_HOURS * 3_600_000

    const expiresAt = new Date(Date.now() + lifetime)

    await repository.createSession(user.id, tokenHash(token), expiresAt, 'console')

    return {
      user: present(user),
      token,
      expiresAt,
    }
  },
  async mobileLogin(username: string, password: string, ip: string, rememberMe = true) {
    const attempts = [
      consumeAttempt(`ip:${ip}`) > 100,
      consumeAttempt(`account:${username.toLowerCase()}`) > 20,
    ]

    if (attempts.some(Boolean)) {
      throw new MobileApiError(t('auth.too_many_login_attempts_try'), 429)
    }

    const user = await repository.findUserWithRoles(username)
    const valid = await verifyPasswordOrLegacy(password, user?.passwordHash ?? (await dummyHash))

    if (!user || !valid) {
      throw new MobileApiError('Invalid credentials', 401)
    }

    if (!user.isActive) {
      throw new MobileApiError('Your account is inactive. Please contact the administrator.', 403)
    }

    const token = randomBytes(32).toString('base64url')

    const lifetime = rememberMe
      ? env.SESSION_REMEMBER_DAYS * 86_400_000
      : env.SESSION_HOURS * 3_600_000

    const expiresAt = new Date(Date.now() + lifetime)

    await Promise.all([
      repository.createSession(user.id, tokenHash(token), expiresAt, 'mobile'),
      repository.updateUserLastLogin(user.id),
    ])

    return {
      token,
      user: formatAuthUser(buildMobileAuthUser(user)),
    }
  },
  async authenticate(token: string) {
    const session = await repository.findSession(tokenHash(token))

    if (!session || session.kind !== 'console') return null

    if (
      session.expiresAt <= new Date() ||
      session.lastSeenAt.getTime() < Date.now() - env.SESSION_IDLE_MINUTES * 60_000 ||
      !isConsoleUser(session.user)
    ) {
      await repository.removeSession(session.tokenHash)

      return null
    }

    if (session.lastSeenAt.getTime() < Date.now() - 60_000) await repository.touch(session.id)

    return present(session.user)
  },
  async setLanguage(userId: string, { language }: AccountLanguageInput) {
    await repository.setLanguage(userId, language)
  },
  async logout(token: string) {
    await repository.removeSession(tokenHash(token))
  },
}
