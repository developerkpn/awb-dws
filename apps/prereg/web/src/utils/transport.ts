import type { BelTransportMode } from '@awb/contracts'

export const TRANSPORT_OPTIONS: { value: BelTransportMode; label: string }[] = [
  {
    value: 'T',
    label: 'T - Truck',
  },
  {
    value: 'V',
    label: 'V - Vessel',
  },
  {
    value: 'R',
    label: 'R - Rail',
  },
  {
    value: 'P',
    label: 'P - Pipeline',
  },
  {
    value: 'L',
    label: 'L - Light vehicle',
  },
  {
    value: 'E',
    label: 'E - Express',
  },
  {
    value: 'A',
    label: 'A - Air',
  },
  {
    value: 'W',
    label: 'W - Waterway',
  },
]

export function transportLabel(code: string) {
  return TRANSPORT_OPTIONS.find((option) => option.value === code)?.label ?? code
}
