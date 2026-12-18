export type RegistrationType = 'jul' | 'bel'

export interface RegistrationTableProps {
  /** Status shown until the user picks another one; empty shows every status. */
  defaultStatus?: string
}

export interface RegistrationTab {
  key: RegistrationType
  label: string
  hint: string
}
