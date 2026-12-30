import { t } from '@awb/i18n'
import { SkeletonCell } from '@awb/ui'
import { poLabel } from '@/utils/registration'
import type { MasterColumns } from '@/types/master'

const text = (value: string | null | undefined) => value || '—'
const kg = (value: string | null) => (value ? Number(value).toLocaleString('en-US') + ' kg' : '—')
const cell = <SkeletonCell width="70%" />

const flag = (value: boolean, label: string) =>
  value ? (
    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
      {label}
    </span>
  ) : (
    '—'
  )

export const MASTER_COLUMNS: MasterColumns = {
  vehicle: [
    {
      key: 'plate',
      header: t('common.plate'),
      skeleton: cell,
      render: (row) => <span className="font-semibold">{row.plateNumber}</span>,
    },
    {
      key: 'transporter',
      header: t('common.transporter'),
      skeleton: cell,
      render: (row) => text([row.transporterCode, row.transporterName].filter(Boolean).join(' · ')),
    },
    {
      key: 'tanker',
      header: t('master.tanker'),
      skeleton: cell,
      render: (row) => text(row.tankerNumber),
    },
    {
      key: 'tare',
      header: t('master.tare_range'),
      skeleton: cell,
      render: (row) =>
        row.tareMinKg || row.tareMaxKg ? `${kg(row.tareMinKg)} – ${kg(row.tareMaxKg)}` : '—',
    },
    {
      key: 'blacklist',
      header: t('master.blacklist'),
      skeleton: cell,
      render: (row) => flag(row.isBlacklisted, t('master.blacklisted')),
    },
  ],
  driver: [
    {
      key: 'license',
      header: t('master.licence_sim'),
      skeleton: cell,
      render: (row) => <span className="font-semibold">{row.licenseNumber}</span>,
    },
    {
      key: 'name',
      header: t('master.name'),
      skeleton: cell,
      render: (row) => row.name,
    },
    {
      key: 'phone',
      header: t('common.phone'),
      skeleton: cell,
      render: (row) => text(row.phone),
    },
    {
      key: 'truck',
      header: t('common.truck'),
      skeleton: cell,
      render: (row) => text(row.truckNumber),
    },
    {
      key: 'blacklist',
      header: t('master.blacklist'),
      skeleton: cell,
      render: (row) => flag(row.isBlacklisted, t('master.blacklisted')),
    },
  ],
  transporter: [
    {
      key: 'code',
      header: t('common.code'),
      skeleton: cell,
      render: (row) => <span className="font-semibold">{row.code}</span>,
    },
    {
      key: 'name',
      header: t('master.name'),
      skeleton: cell,
      render: (row) => row.name,
    },
    {
      key: 'phone',
      header: t('common.phone'),
      skeleton: cell,
      render: (row) => text(row.phone),
    },
    {
      key: 'address',
      header: t('common.address'),
      skeleton: cell,
      render: (row) => <p className="max-w-72 truncate">{text(row.address)}</p>,
    },
    {
      key: 'blacklist',
      header: t('master.blacklist'),
      skeleton: cell,
      render: (row) => flag(row.isBlacklisted, t('master.blacklisted')),
    },
  ],
  tanker: [
    {
      key: 'number',
      header: t('master.tanker'),
      skeleton: cell,
      render: (row) => <span className="font-semibold">{row.number}</span>,
    },
    {
      key: 'truck',
      header: t('common.truck'),
      skeleton: cell,
      render: (row) => text(row.truckNumber),
    },
    {
      key: 'capacity',
      header: t('master.capacity'),
      skeleton: cell,
      render: (row) => kg(row.capacityKg),
    },
  ],
  contract: [
    {
      key: 'do',
      header: 'DO',
      skeleton: cell,
      render: (row) => <span className="font-semibold">{row.doNumber}</span>,
    },
    {
      key: 'po',
      header: 'PO',
      skeleton: cell,
      render: (row) => text(poLabel(row.poNumber, row.poItem)),
    },
    {
      key: 'type',
      header: t('master.type'),
      skeleton: cell,
      render: (row) => row.transactionCode,
    },
    {
      key: 'commodity',
      header: t('common.commodity'),
      skeleton: cell,
      render: (row) => text(row.commodityName ?? row.commodityCode),
    },
    {
      key: 'relation',
      header: t('master.buyer_seller'),
      skeleton: cell,
      render: (row) => text(row.relationName ?? row.relationCode),
    },
    {
      key: 'contract',
      header: t('common.contract'),
      skeleton: cell,
      render: (row) => text(row.contractNumber),
    },
    {
      key: 'pi',
      header: 'PI/SI',
      skeleton: cell,
      render: (row) => text(row.piNumber),
    },
    {
      key: 'qty',
      header: t('common.quantity'),
      skeleton: cell,
      render: (row) =>
        `${kg(row.quantityKg)}${row.tolerancePercent ? ` ± ${row.tolerancePercent}%` : ''}`,
    },
    {
      key: 'closed',
      header: t('common.status'),
      skeleton: cell,
      render: (row) => (row.isClosed ? t('common.closed') : t('master.open')),
    },
  ],
  commodity: [
    {
      key: 'code',
      header: t('common.code'),
      skeleton: cell,
      render: (row) => <span className="font-semibold">{row.code}</span>,
    },
    {
      key: 'name',
      header: t('master.name'),
      skeleton: cell,
      render: (row) => row.name,
    },
    {
      key: 'unit',
      header: t('master.unit'),
      skeleton: cell,
      render: (row) => text(row.unit),
    },
    {
      key: 'tolerance',
      header: t('master.tolerance'),
      skeleton: cell,
      render: (row) => (row.tolerancePercent ? `${row.tolerancePercent}%` : '—'),
    },
    {
      key: 'sap',
      header: t('master.sap_material'),
      skeleton: cell,
      render: (row) => text(row.sapMaterialCode),
    },
  ],
  relation: [
    {
      key: 'code',
      header: t('common.code'),
      skeleton: cell,
      render: (row) => <span className="font-semibold">{row.code}</span>,
    },
    {
      key: 'name',
      header: t('master.name'),
      skeleton: cell,
      render: (row) => row.name,
    },
    {
      key: 'type',
      header: t('master.type'),
      skeleton: cell,
      render: (row) =>
        row.type === 'B' ? t('common.buyer') : row.type === 'S' ? t('master.seller') : '—',
    },
    {
      key: 'city',
      header: t('master.city'),
      skeleton: cell,
      render: (row) => text(row.city),
    },
    {
      key: 'blacklist',
      header: t('master.blacklist'),
      skeleton: cell,
      render: (row) => flag(row.isBlacklisted, t('master.blacklisted')),
    },
  ],
  estate: [
    {
      key: 'code',
      header: t('common.code'),
      skeleton: cell,
      render: (row) => <span className="font-semibold">{row.code}</span>,
    },
    {
      key: 'name',
      header: t('master.name'),
      skeleton: cell,
      render: (row) => row.name,
    },
    {
      key: 'city',
      header: t('master.city'),
      skeleton: cell,
      render: (row) => text(row.city),
    },
    {
      key: 'sap',
      header: t('master.sap_code'),
      skeleton: cell,
      render: (row) => text(row.sapCode),
    },
  ],
  qualityItem: [
    {
      key: 'code',
      header: t('common.code'),
      skeleton: cell,
      render: (row) => <span className="font-semibold">{row.code}</span>,
    },
    {
      key: 'name',
      header: t('master.name'),
      skeleton: cell,
      render: (row) => row.name,
    },
    {
      key: 'sap',
      header: t('master.sap_code'),
      skeleton: cell,
      render: (row) => text(row.sapCode),
    },
  ],
}
