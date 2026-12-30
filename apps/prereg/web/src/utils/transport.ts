import { t } from '@awb/i18n'
import type { BelTransportMode } from '@awb/contracts'

export const TRANSPORT_OPTIONS: { value: BelTransportMode; label: string }[] = [
  {
    value: 'T',
    label: t('common.t_truck'),
  },
  {
    value: 'V',
    label: t('common.v_vessel'),
  },
  {
    value: 'R',
    label: t('common.r_rail'),
  },
  {
    value: 'P',
    label: t('common.p_pipeline'),
  },
  {
    value: 'L',
    label: t('common.l_light_vehicle'),
  },
  {
    value: 'E',
    label: t('common.e_express'),
  },
  {
    value: 'A',
    label: t('common.a_air'),
  },
  {
    value: 'W',
    label: t('common.w_waterway'),
  },
]

export function transportLabel(code: string) {
  return TRANSPORT_OPTIONS.find((option) => option.value === code)?.label ?? code
}
