import { createSign } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { env } from '../../config/env'
import {
  allowedStagesForManager,
  isManagerUser,
  READ_ONLY_MANAGER_ROLES,
} from '../../lib/manager-scope'
import repository from './notification.repository'

const CONNECT_TIMEOUT_MS = 8_000
const BACKOFF_MS = 5 * 60_000

let accessToken: { value: string; expiresAt: number } | null = null
let pausedUntil = 0

/**
 * Push to the managers' Android app (FCM HTTP v1) whose scope covers `stageCode`; null reaches every manager.
 * Best-effort: never throws, so a missing network or credential never fails the weighing that called it.
 */
export async function notifyManagers(
  title: string,
  body: string,
  data: Record<string, string | null | undefined>,
  stageCode: string | null,
): Promise<void> {
  try {
    await send(title, body, data, stageCode)
  } catch (error) {
    console.warn(
      '[fcm] notification skipped:',
      title,
      error instanceof Error ? error.message : error,
    )
  }
}

async function send(
  title: string,
  body: string,
  data: Record<string, string | null | undefined>,
  stageCode: string | null,
) {
  const credentials = await serviceAccount()

  if (!credentials) return

  const tokens = (await repository.deviceTokens()).filter((token) =>
    covers(rolesOf(token.user), stageCode),
  )

  if (!tokens.length) return

  const bearer = await token(credentials)

  if (!bearer) return

  const payload = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value ?? '']))

  for (const { id, deviceToken } of tokens) {
    let response: Response

    try {
      response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${credentials.project_id}/messages:send`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${bearer}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token: deviceToken,
              notification: {
                title,
                body,
              },
              data: payload,
              // High priority: Doze holds normal ones, so alerts would arrive in bursts.
              android: {
                priority: 'high',
                notification: { channel_id: 'cctv_alerts' },
              },
            },
          }),
          signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS),
        },
      )
    } catch (error) {
      // The network, not FCM: the next device would wait the same way.
      holdOff()
      throw error
    }

    if (response.ok) continue

    const failure = (await response.json().catch(() => null)) as {
      error?: { details?: { errorCode?: string }[] }
    } | null

    console.warn(`[fcm] send failed (${response.status}) for token …${deviceToken.slice(-8)}`)

    // 404 UNREGISTERED: the app was uninstalled or its token replaced; it never takes a push again.
    if (
      response.status === 404 &&
      failure?.error?.details?.some((detail) => detail.errorCode === 'UNREGISTERED')
    )
      await repository.removeToken(id)
  }
}

function rolesOf(user: { role: string | null; userRoles: { role: { code: string } }[] }) {
  const roles = user.userRoles.map((userRole) => userRole.role.code)

  return roles.length || !user.role ? roles : [user.role.trim().toLowerCase()]
}

/** Managers only; read-only head-office accounts are left out since they can decide nothing. */
function covers(roles: string[], stageCode: string | null) {
  if (!isManagerUser({ roles } as Parameters<typeof isManagerUser>[0])) return false

  if (roles.every((role) => (READ_ONLY_MANAGER_ROLES as readonly string[]).includes(role)))
    return false

  const allowed = allowedStagesForManager(roles)

  return stageCode === null || allowed === null || allowed.includes(stageCode)
}

async function serviceAccount() {
  if (!env.FCM_SERVICE_ACCOUNT_PATH) return null

  const parsed = JSON.parse(await readFile(env.FCM_SERVICE_ACCOUNT_PATH, 'utf8')) as {
    project_id?: string
    client_email?: string
    private_key?: string
  }

  if (!parsed.project_id || !parsed.client_email || !parsed.private_key)
    throw new Error('FCM service account is missing project_id, client_email or private_key')

  return {
    project_id: parsed.project_id,
    client_email: parsed.client_email,
    private_key: parsed.private_key,
  }
}

/** OAuth2 access token of the service account, kept until shortly before its hour runs out. */
async function token(credentials: { client_email: string; private_key: string }) {
  const now = Date.now()

  if (now < pausedUntil) return null

  if (accessToken && accessToken.expiresAt > now) return accessToken.value

  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const issuedAt = Math.floor(now / 1000)

  const unsigned = `${encode({
    alg: 'RS256',
    typ: 'JWT',
  })}.${encode({
    iss: credentials.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: issuedAt,
    exp: issuedAt + 3600,
  })}`

  const signature = createSign('RSA-SHA256')
    .update(unsigned)
    .sign(credentials.private_key, 'base64url')

  let response: Response

  try {
    response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }),
      signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS),
    })
  } catch (error) {
    holdOff()
    throw error
  }

  if (!response.ok) {
    holdOff()
    throw new Error(`FCM token exchange failed (${response.status})`)
  }

  const { access_token: value } = (await response.json()) as { access_token: string }

  accessToken = {
    value,
    expiresAt: now + 50 * 60_000,
  }

  return value
}

/** After a failure, skip Google for 5 minutes so each weighing does not wait out the timeout again. */
function holdOff() {
  accessToken = null
  pausedUntil = Date.now() + BACKOFF_MS
}
