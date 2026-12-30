import { t } from '@awb/i18n'
import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { Button, Select, SkeletonCell } from '@awb/ui'
import { driverRequestSortFields } from '@awb/contracts'
import { CheckCircle, Pencil, Plus, Truck, Users, XCircle } from '@/ui/icons'
import { useDriverRequestPlants, useDriverRequests } from '@/hooks/driverRequest'
import { useAuth } from '@/hooks/auth'
import { usePagination } from '@/hooks/usePagination'
import { useSorting } from '@/hooks/useSorting'
import { PERMISSION } from '@/constant/PERMISSION'
import { hasPermission } from '@/utils/permission'
import { canReview } from '@/utils/role'
import { getErrorMessage } from '@/utils/errorHandler'
import { tableLayout } from '@/ui/loadingLayouts'
import { Table, type TableColumn } from '@/ui/Table'
import { PageHeader } from '@/ui/Card'
import { Toast, ToastStack } from '@/ui/Toast'
import { EmptyState } from '@/ui/EmptyState'
import ErrorState from '@/components/ErrorState'
import { ReviewDialog } from '../_components/ReviewDialog'
import { RequestDetailDialog } from '../_components/RequestDetailDialog'
import { StatusBadge } from '../_components/StatusBadge'
import { kindNoun } from '@/utils/requestKind'
import type {
  DriverRequestItem,
  DriverRequestReviewAction,
  DriverRequestStatusOption,
} from '@/types/driverRequest'

const reviewerFilters: DriverRequestStatusOption[] = [
  {
    key: 'ALL',
    label: t('common.all'),
  },
  {
    key: 'SUBMITTED',
    label: t('driver_request.pending_review'),
    statuses: 'SUBMITTED',
  },
  {
    key: 'APPROVED',
    label: t('driver_request.waiting_for_sap'),
    statuses: 'APPROVED',
  },
  {
    key: 'SENT_TO_PLANT',
    label: t('driver_request.sent_to_plant'),
    statuses: 'SENT_TO_PLANT',
  },
  {
    key: 'REJECTED',
    label: t('common.rejected'),
    statuses: 'REJECTED',
  },
]

// Requesters only need to know whether a request is still in review, usable or needs fixing.
const requesterFilters: DriverRequestStatusOption[] = [
  {
    key: 'ALL',
    label: t('common.all'),
  },
  {
    key: 'IN_REVIEW',
    label: t('driver_request.in_review'),
    statuses: 'SUBMITTED,APPROVED',
  },
  {
    key: 'READY',
    label: t('driver_request.ready_to_use'),
    statuses: 'SENT_TO_PLANT',
  },
  {
    key: 'NEEDS_REVISION',
    label: t('driver_request.needs_revision'),
    statuses: 'REJECTED',
  },
]

export default function ListDriverRequest() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const pagination = usePagination()
  const plants = useDriverRequestPlants()
  const [viewing, setViewing] = useState<string | null>(null)
  const [action, setAction] = useState<DriverRequestReviewAction | null>(null)

  const reviewer = canReview(user)

  const canCreate = hasPermission(user, PERMISSION.PREREG.CREATE)
  const kind = searchParams.get('kind') === 'vehicle' ? 'VEHICLE' : 'DRIVER'
  const filters = reviewer ? reviewerFilters : requesterFilters
  const rawStatus = searchParams.get('status') ?? (reviewer ? 'SUBMITTED' : 'ALL')
  const filter = filters.find((item) => item.key === rawStatus) ?? filters[0]!
  const status = filter.key

  const plant = searchParams.get('plant') ?? ''
  const notice = (location.state as { notice?: string } | null)?.notice

  const [toast, setToast] = useState<string | null>(notice ?? null)

  const { sortBy, sortDirection, sorting } = useSorting(
    driverRequestSortFields,
    'createdAt',
    'desc',
  )

  const requests = useDriverRequests({
    kind,
    status: filter.statuses,
    siteId: plant || undefined,
    page: pagination.page,
    limit: pagination.limit,
    sortBy,
    sortDirection,
  })

  const setFilter = (key: 'kind' | 'status' | 'plant', value: string) => {
    searchParams.set('page', '1')

    if (value) searchParams.set(key, value)
    else searchParams.delete(key)

    setSearchParams(searchParams)
  }

  const identity: TableColumn<DriverRequestItem> =
    kind === 'DRIVER'
      ? {
          key: 'driver',
          header: t('common.driver'),
          sortKey: 'driverName',
          skeleton: <SkeletonCell lines={2} width="75%" />,
          render: (item) => (
            <button type="button" className="text-left" onClick={() => setViewing(item.id)}>
              <p className="font-medium text-stone-900 hover:underline">{item.driverName}</p>
              <p className="font-mono text-xs text-stone-500">SIM {item.driverLicenseNumber}</p>
            </button>
          ),
        }
      : {
          key: 'vehicle',
          header: t('common.vehicle'),
          sortKey: 'vehiclePlateNumber',
          skeleton: <SkeletonCell width="7rem" />,
          render: (item) => (
            <button
              type="button"
              className="flex items-center gap-1.5 font-mono text-sm font-medium text-stone-900 hover:underline"
              onClick={() => setViewing(item.id)}
            >
              <Truck className="size-4 text-stone-400" />
              {item.vehiclePlateNumber}
            </button>
          ),
        }

  const columns: TableColumn<DriverRequestItem>[] = [
    identity,
    {
      key: 'plant',
      header: t('common.plant'),
      skeleton: <SkeletonCell width="6rem" />,
      render: (item) => <span className="text-sm text-stone-700">{item.plantName ?? '-'}</span>,
    },
    {
      key: 'createdAt',
      header: t('common.submitted'),
      sortKey: 'createdAt',
      skeleton: <SkeletonCell width="6rem" />,
      render: (item) => (
        <span className="text-sm text-stone-600">
          {new Date(item.createdAt).toLocaleDateString('en-GB')}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      sortKey: 'status',
      skeleton: <SkeletonCell kind="badge" width="6rem" />,
      render: (item) => <StatusBadge status={item.status} requester={!reviewer} />,
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      skeleton: <SkeletonCell kind="actions" count={2} />,
      render: (item) => {
        const label = item.driverName ?? item.vehiclePlateNumber ?? ''

        if (reviewer && item.status === 'SUBMITTED')
          return (
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                aria-label={t('driver_request.reject', { label })}
                onClick={() =>
                  setAction({
                    type: 'reject',
                    request: item,
                  })
                }
              >
                <XCircle className="size-4" />
                {t('common.reject')}
              </Button>
              <Button
                size="sm"
                aria-label={t('driver_request.approve', { label })}
                onClick={() =>
                  setAction({
                    type: 'approve',
                    request: item,
                  })
                }
              >
                <CheckCircle className="size-4" />
                {t('common.approve')}
              </Button>
            </div>
          )

        if (item.status === 'REJECTED' && item.submittedBy === user?.id)
          return (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate(`/driver-requests/${item.id}/edit`)}
            >
              <Pencil className="size-3.5" />
              {t('driver_request.revise')}
            </Button>
          )

        return (
          <Button variant="ghost" size="sm" onClick={() => setViewing(item.id)}>
            {t('driver_request.view')}
          </Button>
        )
      },
    },
  ]

  const items = requests.data?.items ?? []
  const noun = kindNoun(kind)

  return (
    <div className="space-y-6">
      <ToastStack>
        {toast && <Toast message={toast} type="success" onDismiss={() => setToast(null)} />}
      </ToastStack>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <PageHeader
          title={t('common.drivers_vehicles')}
          subtitle={
            reviewer
              ? t('driver_request.review_driver_and_vehicle_requests')
              : t('driver_request.register_drivers_and_vehicles_once')
          }
        />
        {canCreate && (
          <Button
            onClick={() =>
              navigate('/driver-requests/new' + (kind === 'VEHICLE' ? '?kind=vehicle' : ''))
            }
            className="shrink-0 gap-1.5"
          >
            <Plus className="size-4" />
            {kind === 'DRIVER' ? t('driver_request.new_driver') : t('driver_request.new_vehicle')}
          </Button>
        )}
      </div>
      <div
        role="tablist"
        aria-label={t('driver_request.request_type')}
        className="flex gap-6 border-b border-stone-200"
      >
        {(
          [
            ['DRIVER', t('common.drivers'), Users],
            ['VEHICLE', t('driver_request.vehicles'), Truck],
          ] as const
        ).map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={kind === value}
            onClick={() => {
              searchParams.delete('sortBy')
              setFilter('kind', value === 'VEHICLE' ? 'vehicle' : '')
            }}
            className={`-mb-px flex items-center gap-2 border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
              kind === value
                ? 'border-brand-600 text-stone-900'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={t('driver_request.status_filter')}
        >
          {filters.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={status === item.key}
              onClick={() => setFilter('status', item.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                status === item.key
                  ? 'bg-stone-900 text-stone-50'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200 hover:text-stone-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {reviewer && (
          <div className="w-56">
            <Select
              aria-label={t('driver_request.plant_filter')}
              value={plant}
              disabled={plants.isLoading}
              onChange={(event) => setFilter('plant', event.target.value)}
            >
              <option value="">
                {plants.isLoading ? t('driver_request.loading_plants') : t('common.all_plants')}
              </option>
              {plants.data?.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>
      {requests.isError ? (
        <ErrorState
          message={getErrorMessage(requests.error)}
          onRetry={() => void requests.refetch()}
        />
      ) : items.length === 0 && !requests.isPending && pagination.page === 1 ? (
        <EmptyState
          title={t('driver_request.no_requests', { noun })}
          icon={<Truck className="size-10 text-stone-300" />}
        >
          <p className="mt-1">
            {status === 'ALL' && canCreate
              ? t('driver_request.you_have_not_registered_any', { noun })
              : t('driver_request.no_requests_match_these_filters', { noun })}
          </p>
        </EmptyState>
      ) : (
        <Table
          columns={tableLayout(kind === 'DRIVER' ? 'requests' : 'vehicles', columns)}
          data={items}
          keyExtractor={(item) => item.id}
          onRowClick={(item) => setViewing(item.id)}
          isLoading={requests.isPending}
          sorting={{
            ...sorting,
            isLoading: requests.isFetching,
          }}
          pagination={{
            ...pagination,
            total: requests.data?.total ?? 0,
            isLoading: requests.isFetching,
          }}
        />
      )}
      <RequestDetailDialog
        requestId={viewing}
        onClose={() => setViewing(null)}
        onReview={(next) => {
          setViewing(null)
          setAction(next)
        }}
      />
      <ReviewDialog action={action} onClose={() => setAction(null)} />
    </div>
  )
}
