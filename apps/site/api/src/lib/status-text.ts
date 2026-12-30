import type { RegistrationStatus } from '@awb/contracts'
import { t, type TextKey } from '@awb/i18n'

const KEYS: Record<RegistrationStatus, TextKey> = {
  ACTIVE: 'registration.status_active',
  ON_HOLD: 'registration.status_on_hold',
  REJECTED: 'registration.status_rejected',
  COMPLETED: 'registration.status_completed',
  CANCELLED: 'registration.status_cancelled',
}

/** A registration status inside a sentence: "selesai", "completed". */
export function statusText(status: string) {
  const key = KEYS[status as RegistrationStatus] as TextKey | undefined

  return key ? t(key) : status.toLowerCase()
}
