import type { ReactNode } from 'react'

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
  icon: ReactNode
  end?: boolean
  show: boolean
  children?: NavSubItem[]
}

export type NavSubItem = {
  to: string
  label: string
  icon: ReactNode
}

export interface LoadingStateProps {
  message?: string
  shell?: boolean
}

/** The background of the content panel: white for lists, grey behind the cards of a detail page. */
export type PageCanvas = 'plain' | 'muted'

export interface DetailPageProps {
  /** A link back to where the record was opened from. */
  back?: { label: string; onClick: () => void }
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  /** Messages across the full width, above the columns. */
  alerts?: ReactNode
  /** A panel on the right that stays visible while scrolling, from xl up. */
  aside?: ReactNode
  asideWidth?: 'md' | 'lg'
  children: ReactNode
}

export interface DetailCardProps {
  title: ReactNode
  /** Id of the title, for a section labelled by it. */
  titleId?: string
  description?: ReactNode
  icon?: ReactNode
  action?: ReactNode
  /** No padding around the body, for a table or strip that runs edge to edge. */
  flush?: boolean
  invalid?: boolean
  id?: string
  className?: string
  children: ReactNode
}

export interface DetailInfoProps {
  label: string
  value: ReactNode
  sub?: ReactNode
  icon?: ReactNode
  mono?: boolean
  className?: string
}
