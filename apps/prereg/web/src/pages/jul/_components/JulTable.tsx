import { truckCount } from '@/utils/truckCount'
import { t } from '@awb/i18n'
import { useNavigate, useSearchParams } from 'react-router'
import { julSortFields, julRequestStatus, type JulRequestSummary } from '@awb/contracts'
import { Button, Input, Select, SkeletonCell, Table, type TableColumn } from '@awb/ui'
import { useJulList } from '@/hooks/jul'
import { usePagination } from '@/hooks/usePagination'
import { useSorting } from '@/hooks/useSorting'
import { useDebounce } from '@/hooks/useDebounce'
import ErrorState from '@/components/ErrorState'
import { Badge } from '@/ui'
import { ArrowRight } from '@/ui/icons'
import type { RegistrationTableProps } from '@/types/registration'
import { JUL_REQUEST_BADGE } from './julStatus'

const emptyMessage = (status: string) =>
  status === 'SUBMITTED'
    ? t('common.nothing_is_waiting_for_approval')
    : status
      ? t('jul.no_jul_registrations')
      : t('jul.no_jul_registrations_yet')

export default function JulTable({ defaultStatus = '' }: RegistrationTableProps) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const pagination = usePagination()
  const { sortBy, sortDirection, sorting } = useSorting(julSortFields, 'createdAt', 'desc')
  const status = params.get('status') ?? defaultStatus
  const search = useDebounce(pagination.q, 300)

  const query = useJulList({
    page: pagination.page,
    limit: pagination.limit,
    sortBy,
    sortDirection,
    status: status || undefined,
    search: search || undefined,
  })

  const columns: TableColumn<JulRequestSummary>[] = [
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
            {row.isMulti ? t('jul.multi_do') + ' ' : ''}
            {row.documents.slice(0, 2).join(', ')}
            {row.documents.length > 2 ? ` +${row.documents.length - 2}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: t('common.customer_vendor'),
      sortKey: 'customer',
      width: '24%',
      skeleton: <SkeletonCell lines={2} width="75%" />,
      render: (row) => (
        <div>
          <p>{row.customer.name}</p>
          <p className="mt-1 text-xs text-stone-500">{row.customer.username}</p>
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
          <Badge variant={JUL_REQUEST_BADGE[row.status].variant}>
            {JUL_REQUEST_BADGE[row.status].label}
          </Badge>
          <p className="mt-1 text-xs text-stone-500">
            {row.status === 'DRAFT'
              ? truckCount(row.lineCount)
              : t('jul.of_loading_notes_ready', {
                  completedCount: row.completedCount,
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
      skeleton: <SkeletonCell kind="actions" count={1} />,
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('common.open', { number: row.number })}
          onClick={() => navigate('/jul/' + row.id)}
        >
          <ArrowRight className="size-4" />
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        <Input
          aria-label={t('jul.search_jul_registrations')}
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
          {julRequestStatus.options.map((value) => (
            <option key={value} value={value}>
              {JUL_REQUEST_BADGE[value].label}
            </option>
          ))}
        </Select>
      </div>
      {query.isError ? (
        <ErrorState
          message={t('jul.unable_to_load_jul_registrations')}
          onRetry={() => query.refetch()}
        />
      ) : (
        <Table
          columns={columns}
          data={query.data?.items ?? []}
          keyExtractor={(row) => row.id}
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
    </div>
  )
}
