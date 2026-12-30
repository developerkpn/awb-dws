import { t } from '@awb/i18n'
import { SkeletonCell, type TableColumn } from '@awb/ui'

export const tableLoadingColumns: Record<
  'accounts' | 'roles' | 'permissions' | 'requests' | 'vehicles' | 'jul',
  TableColumn<never>[]
> = {
  jul: [
    {
      key: 'number',
      header: t('common.registration'),
      skeleton: <SkeletonCell lines={2} width="80%" />,
    },
    {
      key: 'customer',
      header: t('common.customer_vendor'),
      skeleton: <SkeletonCell lines={2} width="75%" />,
    },
    {
      key: 'status',
      header: t('common.status'),
      skeleton: <SkeletonCell lines={2} width="70%" />,
    },
    {
      key: 'createdAt',
      header: t('common.created'),
      skeleton: <SkeletonCell width="6rem" />,
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      skeleton: <SkeletonCell kind="actions" count={1} />,
    },
  ].map((column) => ({
    ...column,
    render: () => null,
  })) as TableColumn<never>[],
  requests: [
    {
      key: 'driver',
      header: t('common.driver'),
      skeleton: <SkeletonCell lines={2} width="75%" />,
    },
    {
      key: 'plant',
      header: t('common.plant'),
      skeleton: <SkeletonCell width="6rem" />,
    },
    {
      key: 'createdAt',
      header: t('common.submitted'),
      skeleton: <SkeletonCell width="6rem" />,
    },
    {
      key: 'status',
      header: t('common.status'),
      skeleton: <SkeletonCell kind="badge" width="6rem" />,
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      skeleton: <SkeletonCell kind="actions" count={2} />,
    },
  ].map((column) => ({
    ...column,
    render: () => null,
  })) as TableColumn<never>[],
  vehicles: [
    {
      key: 'vehicle',
      header: t('common.vehicle'),
      skeleton: <SkeletonCell width="7rem" />,
    },
    {
      key: 'plant',
      header: t('common.plant'),
      skeleton: <SkeletonCell width="6rem" />,
    },
    {
      key: 'createdAt',
      header: t('common.submitted'),
      skeleton: <SkeletonCell width="6rem" />,
    },
    {
      key: 'status',
      header: t('common.status'),
      skeleton: <SkeletonCell kind="badge" width="6rem" />,
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      skeleton: <SkeletonCell kind="actions" count={2} />,
    },
  ].map((column) => ({
    ...column,
    render: () => null,
  })) as TableColumn<never>[],
  accounts: [
    {
      key: 'name',
      header: t('common.user'),
      skeleton: <SkeletonCell lines={2} width="9rem" />,
    },
    {
      key: 'role',
      header: t('common.role'),
      skeleton: <SkeletonCell lines={2} width="7rem" />,
    },
    {
      key: 'contact',
      header: t('common.contact'),
      skeleton: <SkeletonCell lines={2} width="9rem" />,
    },
    {
      key: 'plants',
      header: t('common.plant_access'),
      skeleton: <SkeletonCell lines={2} width="8rem" />,
    },
    {
      key: 'status',
      header: t('common.status'),
      skeleton: <SkeletonCell width="3rem" />,
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      skeleton: <SkeletonCell kind="actions" />,
    },
  ].map((column) => ({
    ...column,
    render: () => null,
  })) as TableColumn<never>[],
  roles: [
    {
      key: 'role',
      header: t('common.role'),
      skeleton: <SkeletonCell lines={2} width="9rem" />,
    },
    {
      key: 'description',
      header: t('common.description'),
      skeleton: <SkeletonCell lines={2} width="80%" />,
    },
    {
      key: 'permissions',
      header: t('common.access'),
      skeleton: <SkeletonCell width="6rem" />,
    },
    {
      key: 'status',
      header: t('common.status'),
      skeleton: <SkeletonCell width="3rem" />,
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      skeleton: <SkeletonCell kind="actions" count={1} />,
    },
  ].map((column) => ({
    ...column,
    render: () => null,
  })) as TableColumn<never>[],
  permissions: [
    {
      key: 'select',
      header: t('common.access'),
      width: 70,
      skeleton: <SkeletonCell kind="checkbox" />,
    },
    {
      key: 'permission',
      header: t('common.permission'),
      skeleton: <SkeletonCell lines={2} width="75%" />,
    },
    {
      key: 'module',
      header: t('common.module'),
      skeleton: <SkeletonCell width="6rem" />,
    },
    {
      key: 'action',
      header: t('common.action'),
      skeleton: <SkeletonCell kind="badge" />,
    },
  ].map((column) => ({
    ...column,
    render: () => null,
  })),
}

export const loadingCell = (view: keyof typeof tableLoadingColumns, key: string) =>
  tableLoadingColumns[view].find((column) => column.key === key)?.skeleton

const widths: Record<keyof typeof tableLoadingColumns, Record<string, string>> = {
  jul: {
    number: '24%',
    customer: '24%',
    status: '20%',
    createdAt: '20%',
    actions: '12%',
  },
  requests: {
    driver: '32%',
    plant: '18%',
    createdAt: '14%',
    status: '18%',
    actions: '18%',
  },
  vehicles: {
    vehicle: '32%',
    plant: '18%',
    createdAt: '14%',
    status: '18%',
    actions: '18%',
  },
  accounts: {
    name: '23%',
    role: '16%',
    contact: '19%',
    plants: '17%',
    status: '10%',
    actions: '15%',
  },
  roles: {
    role: '22%',
    description: '35%',
    permissions: '18%',
    status: '13%',
    actions: '12%',
  },
  permissions: {
    select: '9%',
    permission: '51%',
    module: '22%',
    action: '18%',
  },
}

export function tableLayout<T>(
  view: keyof typeof tableLoadingColumns,
  columns: TableColumn<T>[],
): TableColumn<T>[] {
  return columns.map((column) => ({
    ...column,
    width: widths[view][column.key] ?? column.width,
    skeleton: loadingCell(view, column.key),
  }))
}
export const loadingColumnsFor = (view: keyof typeof tableLoadingColumns) =>
  tableLayout(view, tableLoadingColumns[view])
