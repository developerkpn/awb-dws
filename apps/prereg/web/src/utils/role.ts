import type { AuthUser } from '@/types/auth'
import { hasPermission } from './permission'

/** HO staff see every partner's registrations instead of their own. */
export function isStaff(user: AuthUser | null | undefined) {
  return ['ADMIN', 'LOGISTIC', 'COMMERCIAL'].includes(user?.role ?? '')
}

export function canReview(user: AuthUser | null | undefined) {
  return (
    user?.role === 'ADMIN' || (user?.role === 'LOGISTIC' && hasPermission(user, 'prereg:approve'))
  )
}
