import { t } from '@awb/i18n'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  belSortFields,
  belRequestStatus,
  type BelRequestStatus,
  type BelRequestSummary,
} from '@awb/contracts'
import { Button, Input, Select, SkeletonCell, Table, type TableColumn } from '@awb/ui'
import { useBelList } from '@/hooks/bel'
import { usePagination } from '@/hooks/usePagination'
import { useSorting } from '@/hooks/useSorting'
import { useDebounce } from '@/hooks/useDebounce'
import { useAuth } from '@/hooks/auth'
import { hasPermission } from '@/utils/permission'
import ErrorState from '@/components/ErrorState'
import { Badge } from '@/ui'
import { ArrowRight, Trash } from '@/ui/icons'
import type { RegistrationTableProps } from '@/types/registration'
import CancelBelModal from './CancelBelModal'
import { BEL_STATUS_BADGE } from './belStatus'

const emptyMessage = (status: string) =>
  status === 'SUBMITTED'
    ? t('common.nothing_is_waiting_for_approval')
    : status
      ? t('bel.no_bel_registrations')
      : t('bel.no_bel_registrations_yet')

export default function BelTable({ defaultStatus = '' }: RegistrationTableProps) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const pagination = usePagination()
  const { sortBy, sortDirection, sorting } = useSorting(belSortFields, 'createdAt', 'desc')
  const status = params.get('status') ?? defaultStatus
  const search = useDebounce(pagination.q, 300)
  const canCancel = hasPermission(user, 'prereg:update')
  const [cancelling, setCancelling] = useState<BelRequestSummary | null>(null)

  const query = useBelList({
    page: pagination.page,
    limit: pagination.limit,
    sortBy,
    sortOrder: sortDirection,
    status: status ? (status as BelRequestStatus) : undefined,
    search: search || undefined,
  })

  const columns: TableColumn<BelRequestSummary>[] = [
    {
      key: 'number',
      header: t('common.registration'),
      sortKey: 'number',
      width: '24%',
      skeleton: <SkeletonCell lines={2} width="80%" />,
      render: (row) => (
        <div>
          <p className="truncate font-medium text-stone-900" title={row.number}>
            {row.number}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {row.documents.slice(0, 2).join(', ')}
            {row.documents.length > 2 ? ` +${row.documents.length - 2}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: t('common.customer_vendor'),
      sortKey: 'vendor',
      width: '24%',
      skeleton: <SkeletonCell lines={2} width="75%" />,
      render: (row) => (
        <div>
          <p>{row.vendor.name}</p>
          <p className="mt-1 text-xs text-stone-500">{row.vendor.username}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      sortKey: 'status',
      width: '20%',
      skeleton: <SkeletonCell lines={2} width="70%" />,
      render: (row) => (
        <div>
          <Badge variant={BEL_STATUS_BADGE[row.status].variant}>
            {BEL_STATUS_BADGE[row.status].label}
          </Badge>
          <p className="mt-1 text-xs text-stone-500">
            {t('bel.of_trucks_approved', {
              approvedCount: row.approvedCount,
              lineCount: row.lineCount,
            })}
          </p>
        </div>
      ),
    },
    {
      key: 'createdAt',
      header: t('common.created'),
      sortKey: 'createdAt',
      width: '20%',
      skeleton: <SkeletonCell width="6rem" />,
      render: (row) => new Date(row.createdAt).toLocaleDateString('en-GB'),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      width: '12%',
      skeleton: <SkeletonCell kind="actions" count={2} />,
      render: (row) => (
        <div className="flex justify-end gap-1">
          {canCancel && ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(row.status) && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('common.cancel_with_number', { number: row.number })}
              title={t('common.cancel_registration')}
              onClick={() => setCancelling(row)}
            >
              <Trash className="size-4 text-rose-600" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('common.open', { number: row.number })}
            onClick={() => navigate('/bel/' + row.id)}
          >
            <ArrowRight className="size-4" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        <Input
          aria-label={t('bel.search_bel_registrations')}
          placeholder={t('common.search_registrations_or_documents')}
          value={pagination.q}
          onChange={(event) => pagination.onSearchChange(event.target.value)}
          className="sm:max-w-sm"
        />
        <Select
          aria-label={t('common.registration_status')}
          value={status}
          onChange={(event) => {
            const next = new URLSearchParams(params)

            next.set('status', event.target.value)
            next.set('page', '1')
            setParams(next)
          }}
        >
          <option value="">{t('common.all_statuses')}</option>
          {belRequestStatus.options.map((value) => (
            <option key={value} value={value}>
              {BEL_STATUS_BADGE[value].label}
            </option>
          ))}
        </Select>
      </div>
      {query.isError ? (
        <ErrorState
          message={t('bel.unable_to_load_bel_registrations')}
          onRetry={() => query.refetch()}
        />
      ) : (
        <Table
          columns={columns}
          data={query.data?.items ?? []}
          keyExtractor={(row) => row.id}
          onRowClick={(row) => navigate('/bel/' + row.id)}
          isLoading={query.isPending}
          sorting={{
            ...sorting,
            isLoading: query.isFetching,
          }}
          pagination={{
            ...pagination,
            total: query.data?.total ?? 0,
            isLoading: query.isFetching,
          }}
          emptyMessage={emptyMessage(status)}
        />
      )}
      {cancelling && (
        <CancelBelModal registration={cancelling} onClose={() => setCancelling(null)} />
      )}
    </div>
  )
}
