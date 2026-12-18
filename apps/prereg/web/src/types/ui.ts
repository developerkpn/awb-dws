export type ToastType = 'success' | 'error'

export type BadgeVariant =
  | 'default'
  | 'active'
  | 'inactive'
  | 'internal'
  | 'partner'
  | 'admin'
  | 'info'
  | 'warning'
  | 'danger'

export interface StatusBadgeInfo {
  label: string
  variant: BadgeVariant
}

/** A ready truck's QR pass: its code and the lines printed under it. */
export interface TruckPassProps {
  code: string
  details: [label: string, value: string][]
}
