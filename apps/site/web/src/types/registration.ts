import type { ReactNode } from 'react'
import type { FieldPath, UseFormReturn } from 'react-hook-form'
import type { QuantityInputProps } from '@awb/ui'
import type {
  OriginTicketFigures,
  RegistrationCreateData,
  RegistrationCreateInput,
  RegistrationDoInput,
  RegistrationListItem,
  RegistrationPhase,
  RegistrationPrefill,
  RegistrationSortField,
  SortDirection,
} from '@awb/contracts'

export interface RegistrationListParams {
  page: number
  limit: number
  search?: string
  from?: string
  to?: string
  phase?: RegistrationPhase
  sortBy: RegistrationSortField
  sortDirection: SortDirection
}

export type RegistrationForm = UseFormReturn<
  RegistrationCreateInput,
  unknown,
  RegistrationCreateData
>

export interface DecimalInputProps extends Omit<
  QuantityInputProps,
  'value' | 'onValueChange' | 'name' | 'form' | 'maxDecimals'
> {
  form: RegistrationForm
  name: FieldPath<RegistrationCreateInput>
}

export type SectionId = 'source' | 'truck' | 'load' | 'otherParty' | 'card' | 'extras'

export interface RegistrationSectionProps {
  form: RegistrationForm
}

export interface OriginSectionProps extends RegistrationSectionProps {
  origin: RegistrationOrigin
}

export interface OtherPartySectionProps extends OriginSectionProps {
  ticket: OriginTicketFigures | null
}

export interface SourceSectionProps extends OriginSectionProps {
  onOriginChange: (origin: RegistrationOrigin) => void
  filled: RegistrationPrefill | null
  onFilledChange: (filled: RegistrationPrefill | null) => void
}

export interface SectionProps {
  id: SectionId
  step?: number
  title: string
  description?: string
  action?: ReactNode
  invalid?: boolean
  children: ReactNode
}

export interface ChoiceOption<T extends string> {
  value: T
  label: string
  description?: string
}

/** Where the truck comes from: a group weighbridge (staging ticket) or another party (QR). */
export type RegistrationOrigin = 'INTERCOMPANY' | 'OTHER_PARTY'

export interface ChoiceGroupProps<T extends string> {
  label: string
  value: T | undefined
  options: readonly ChoiceOption<T>[]
  onChange: (value: T) => void
  invalid?: boolean
  disabled?: boolean
}

export interface GroupProps {
  title: string
  children: ReactNode
}

export interface SummaryRow {
  section: SectionId
  label: string
  value: string
  state: 'done' | 'missing' | 'optional'
  optional?: boolean
}

export interface RevealProps {
  label: string
  open: boolean
  onOpen: () => void
  children: ReactNode
}

export interface DisclosureProps {
  title: string
  summary?: string
  defaultOpen?: boolean
  children: ReactNode
}

export interface DoCardProps extends RegistrationSectionProps {
  index: number
  ticket: OriginTicketFigures | null
  expanded: boolean
  onExpand: () => void
  onCollapse: () => void
  onRemove: () => void
}

export type DoTextField = keyof RegistrationDoInput

export interface LoadingNoteFieldProps extends RegistrationSectionProps {
  index: number
  doNumber: string
}

export interface LoadSectionProps extends RegistrationSectionProps {
  ticket: OriginTicketFigures | null
}

export interface QualityListProps extends LoadSectionProps {
  doNumber: string
  label?: string
}

export interface SummaryPanelProps extends RegistrationSectionProps {
  submitted: boolean
  isSaving: boolean
  onSave: () => void
  onCancel: () => void
}

export interface PhaseTab {
  value: RegistrationPhase | 'ALL'
  label: string
  count: number | undefined
}

export interface RegistrationCellProps {
  row: RegistrationListItem
}

export interface RegistrationTimeCellProps extends RegistrationCellProps {
  now: number
}

export interface CameraCaptureProps {
  onCapture: (dataUrl: string) => void
  onClose: () => void
}

export interface QrScannerProps {
  onScan: (text: string) => void
  onClose: () => void
}
