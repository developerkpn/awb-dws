import { t } from '@awb/i18n'
import type { MasterKind, MasterPullStatus } from '@awb/contracts'
import {
  Building,
  FileText,
  Flask,
  Handshake,
  IdCard,
  Package,
  Tanker,
  Trees,
  Truck,
} from '@/ui/icons'
import { formatDateTime } from '@/utils/date'
import type { MasterKindInfo } from '@/types/master'

export function pullSummary(status: MasterPullStatus | undefined) {
  if (!status) return ''

  if (!status.lastPulledAt) return t('common.not_pulled_from_sap_yet')

  const time = formatDateTime(status.lastPulledAt)

  return status.lastPullStatus === 'FAILED'
    ? t('master.last_pull_failed', { time })
    : t('master.last_pull', { time })
}

export const MASTER_INFO: Record<MasterKind, MasterKindInfo> = {
  contract: {
    label: t('common.po_do_register'),
    description: t('common.po_and_do_register'),
    icon: FileText,
  },
  vehicle: {
    label: t('common.trucks'),
    description: t('common.plates_with_transporter_tanker'),
    icon: Truck,
  },
  driver: {
    label: t('common.drivers'),
    description: t('common.driver_licences_sim_and_names'),
    icon: IdCard,
  },
  transporter: {
    label: t('common.transporters'),
    description: t('common.transport_companies'),
    icon: Building,
  },
  tanker: {
    label: t('common.tankers'),
    description: t('common.tanker_numbers_and_capacity'),
    icon: Tanker,
  },
  commodity: {
    label: t('common.commodities'),
    description: t('common.materials_with_unit_and_tolerance'),
    icon: Package,
  },
  relation: {
    label: t('common.buyers_sellers'),
    description: t('common.customers_and_vendors'),
    icon: Handshake,
  },
  estate: {
    label: t('common.estates'),
    description: t('common.estates_kebun_that_supply'),
    icon: Trees,
  },
  qualityItem: {
    label: t('common.qc_items'),
    description: t('common.quality_parameters_such_as_ffa'),
    icon: Flask,
  },
}

export const MASTER_ORDER = Object.keys(MASTER_INFO) as MasterKind[]
