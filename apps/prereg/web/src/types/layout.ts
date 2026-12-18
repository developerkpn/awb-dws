export interface NavbarProps {
  title: string
  collapsed: boolean
  onToggle: () => void
}

export type NavGroup = {
  label: string
  items: NavItem[]
}

export type NavItem = {
  to: string
  label: string
  icon: React.ReactNode
  end?: boolean
  /** Other path prefixes whose pages belong to this item, such as its detail pages. */
  also?: string[]
  show: boolean
}

export interface RBACLayoutProps {
  permission?: string
  adminOnly?: boolean
  allowedRoles?: string[]
  disallowedRoles?: string[]
}
