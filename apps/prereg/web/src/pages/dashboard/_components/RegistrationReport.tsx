import { useNavigate, useSearchParams } from 'react-router'
import {
  registrationReportSortFields,
  registrationReportStatuses,
  registrationReportTypes,
  type RegistrationReportRow,
  type RegistrationReportStatus,
  type RegistrationReportType,
} from '@awb/contracts'
import { Button, Input, Select, SkeletonCell, Table, type TableColumn } from '@awb/ui'
import { useRegistrationReport, useReportOptions } from '@/hooks/registrationReport'
import { usePagination } from '@/hooks/usePagination'
import { useSorting } from '@/hooks/useSorting'
import { useDebounce } from '@/hooks/useDebounce'
import { useAuth } from '@/hooks/auth'
import ErrorState from '@/components/ErrorState'
import { Badge } from '@/ui/Badge'
import { isStaff } from '@/utils/role'
import { STATUS_TONE } from '@/utils/status'
import type { StatusBadgeInfo } from '@/types/ui'
import { FileDownload, RefreshCw } from '@/ui/icons'

const STATUS_BADGE: Record<RegistrationReportStatus, StatusBadgeInfo> = {
  SUBMITTED: {
    label: 'Waiting for approval',
    variant: STATUS_TONE.waiting,
  },
  APPROVED: {
    label: 'Approved',
    variant: STATUS_TONE.done,
  },
  REJECTED: {
    label: 'Rejected',
    variant: STATUS_TONE.stopped,
  },
  PARTIAL: {
    label: 'Partly approved',
    variant: STATUS_TONE.waiting,
  },
  CANCELLED: {
    label: 'Cancelled',
    variant: STATUS_TONE.stopped,
  },
  EXPIRED: {
    label: 'Expired',
    variant: STATUS_TONE.stopped,
  },
  COMPLETED: {
    label: 'Loading note ready',
    variant: STATUS_TONE.done,
  },
  SAP_PENDING: {
    label: 'Creating loading note',
    variant: STATUS_TONE.waiting,
  },
  SAP_RETRY: {
    label: 'SAP retry needed',
    variant: STATUS_TONE.waiting,
  },
  SAP_UNKNOWN: {
    label: 'Checking SAP',
    variant: STATUS_TONE.waiting,
  },
}

function fmt(date: string | null | undefined) {
  if (!date) return '—'

  return new Date(date).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

export default function RegistrationReport() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const isInternal = isStaff(user)

  const [params, setParams] = useSearchParams()
  const pagination = usePagination()

  const { sortBy, sortDirection, sorting } = useSorting(
    registrationReportSortFields,
    'requestedAt',
    'desc',
  )

  const search = useDebounce(pagination.q, 300)

  const dateFrom = params.get('dateFrom') ?? ''
  const dateTo = params.get('dateTo') ?? ''
  const dateField = params.get('dateField') ?? 'request'
  const type = (params.get('type') ?? '') as RegistrationReportType | ''
  const status = (params.get('status') ?? '') as RegistrationReportStatus | ''
  const plantId = params.get('plantId') ?? ''
  const partnerId = params.get('partnerId') ?? ''

  const hasActiveFilters = Boolean(
    dateFrom ||
    dateTo ||
    type ||
    status ||
    plantId ||
    partnerId ||
    pagination.q ||
    dateField !== 'request',
  )

  const updateParam = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params)

    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }

    next.set('page', '1')
    setParams(next, { replace: true })
  }

  const handleReset = () => {
    pagination.onSearchChange('')
    setParams(new URLSearchParams(), { replace: true })
  }

  const query = useRegistrationReport({
    page: pagination.page,
    limit: pagination.limit,
    sortBy,
    sortDirection,
    dateField: dateField || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    type: type || undefined,
    status: status || undefined,
    plantId: plantId || undefined,
    partnerId: partnerId || undefined,
    search: search || undefined,
  })

  const options = useReportOptions()

  const handleExport = () => {
    const qs = new URLSearchParams()

    if (dateField) qs.set('dateField', dateField)

    if (dateFrom) qs.set('dateFrom', dateFrom)

    if (dateTo) qs.set('dateTo', dateTo)

    if (type) qs.set('type', type)

    if (status) qs.set('status', status)

    if (plantId) qs.set('plantId', plantId)

    if (partnerId) qs.set('partnerId', partnerId)

    if (search) qs.set('search', search)

    qs.set('sortBy', sortBy)
    qs.set('sortDirection', sortDirection)

    window.open('/api/registration-reports/export?' + qs.toString(), '_blank')
  }

  const columns: TableColumn<RegistrationReportRow>[] = [
    {
      key: 'registrationNumber',
      header: 'Registration',
      sortKey: 'registrationNumber',
      width: '15%',
      skeleton: <SkeletonCell lines={2} width="80%" />,
      render: (row) => (
        <div>
          <p className="font-medium break-all text-stone-900">{row.registrationNumber}</p>
          <Badge className="mt-1">{row.type}</Badge>
        </div>
      ),
    },
    {
      key: 'documentNumber',
      header: 'DO / PO number',
      sortKey: 'documentNumber',
      width: '12%',
      skeleton: <SkeletonCell lines={2} width="75%" />,
      render: (row) => (
        <div>
          <p>{row.documentNumber}</p>
          {row.documentItem && (
            <p className="mt-1 text-xs text-stone-500">Item {row.documentItem}</p>
          )}
          {row.loadingNoteNumber && (
            <p className="mt-1 text-xs text-stone-500">LN {row.loadingNoteNumber}</p>
          )}
        </div>
      ),
    },
    {
      key: 'partnerName',
      header: 'Customer / vendor',
      sortKey: 'partnerName',
      width: '13%',
      skeleton: <SkeletonCell lines={2} width="80%" />,
      render: (row) => (
        <div>
          <p>{row.partner.name}</p>
          <p className="mt-1 text-xs text-stone-500">{row.plant.name}</p>
        </div>
      ),
    },
    {
      key: 'requestedAt',
      header: 'Request date',
      sortKey: 'requestedAt',
      width: '10%',
      skeleton: <SkeletonCell width="6rem" />,
      render: (row) => fmt(row.requestedAt),
    },
    {
      key: 'loadingDate',
      header: 'Loading date',
      sortKey: 'loadingDate',
      width: '10%',
      skeleton: <SkeletonCell width="6rem" />,
      render: (row) => fmt(row.loadingDate),
    },
    {
      key: 'driverName',
      header: 'Driver / vehicle',
      sortKey: 'driverName',
      width: '12%',
      skeleton: <SkeletonCell lines={2} width="70%" />,
      render: (row) => (
        <div>
          <p>{row.driverName ?? '—'}</p>
          {row.vehiclePlateNumber && (
            <p className="mt-1 font-mono text-xs text-stone-500">{row.vehiclePlateNumber}</p>
          )}
        </div>
      ),
    },
    {
      key: 'plannedQuantity',
      header: 'Planned qty',
      sortKey: 'plannedQuantity',
      width: '10%',
      skeleton: <SkeletonCell width="5rem" />,
      render: (row) => (
        <span>
          {Number(row.plannedQuantity).toLocaleString('en-US')} {row.uom}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      width: '18%',
      skeleton: <SkeletonCell width="6rem" />,
      render: (row) => (
        <Badge variant={STATUS_BADGE[row.status].variant}>{STATUS_BADGE[row.status].label}</Badge>
      ),
    },
  ]

  const handleRowClick = (row: RegistrationReportRow) => {
    const path = row.type === 'JUL' ? `/jul/${row.registrationId}` : `/bel/${row.registrationId}`

    navigate(path)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          aria-label="Search registrations"
          placeholder="Search registration, DO/PO, plate, license…"
          value={pagination.q}
          onChange={(e) => pagination.onSearchChange(e.target.value)}
          className="sm:max-w-sm"
        />

        <Select
          aria-label="Registration type"
          value={type}
          onChange={(e) => updateParam({ type: e.target.value })}
        >
          <option value="">All types</option>
          {registrationReportTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Status"
          value={status}
          onChange={(e) => updateParam({ status: e.target.value })}
        >
          <option value="">All statuses</option>
          {registrationReportStatuses.map((s) => (
            <option key={s} value={s}>
              {STATUS_BADGE[s].label}
            </option>
          ))}
        </Select>

        {isInternal && options.data && options.data.plants.length > 0 && (
          <Select
            aria-label="Plant"
            value={plantId}
            onChange={(e) => updateParam({ plantId: e.target.value })}
          >
            <option value="">All plants</option>
            {options.data.plants.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        )}

        {isInternal && options.data && options.data.partners.length > 0 && (
          <Select
            aria-label="Customer / vendor"
            value={partnerId}
            onChange={(e) => updateParam({ partnerId: e.target.value })}
          >
            <option value="">All partners</option>
            {options.data.partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.type}
              </option>
            ))}
          </Select>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Select
          aria-label="Date field"
          value={dateField}
          onChange={(e) => updateParam({ dateField: e.target.value })}
        >
          <option value="request">Request date</option>
          <option value="loading">Loading date</option>
        </Select>
        <div className="w-40">
          <Input
            type="date"
            aria-label="Date from"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => updateParam({ dateFrom: e.target.value })}
          />
        </div>
        <span className="text-sm text-stone-500">to</span>
        <div className="w-40">
          <Input
            type="date"
            aria-label="Date to"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => updateParam({ dateTo: e.target.value })}
          />
        </div>

        <div className="ml-auto flex items-center gap-2">
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={handleReset}>
              <RefreshCw className="size-3.5" />
              Reset
            </Button>
          )}

          <Button variant="outline" onClick={handleExport}>
            <FileDownload className="size-4" />
            Export Excel
          </Button>
        </div>
      </div>

      {query.isError ? (
        <ErrorState message="Unable to load registration report." onRetry={() => query.refetch()} />
      ) : (
        <Table
          columns={columns}
          data={query.data?.items ?? []}
          keyExtractor={(row) => row.id}
          isLoading={query.isPending}
          onRowClick={handleRowClick}
          sorting={{
            ...sorting,
            isLoading: query.isFetching,
          }}
          pagination={{
            ...pagination,
            total: query.data?.total ?? 0,
            isLoading: query.isFetching,
          }}
          emptyMessage="No registration records found."
        />
      )}
    </div>
  )
}
