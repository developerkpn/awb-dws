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
import { currentLanguage, formatDate, t } from '@awb/i18n'
import type { StatusBadgeInfo } from '@/types/ui'
import { FileDownload, RefreshCw } from '@/ui/icons'

const STATUS_BADGE: Record<RegistrationReportStatus, StatusBadgeInfo> = {
  SUBMITTED: {
    label: t('common.waiting_for_approval'),
    variant: STATUS_TONE.waiting,
  },
  APPROVED: {
    label: t('common.approved'),
    variant: STATUS_TONE.done,
  },
  REJECTED: {
    label: t('common.rejected'),
    variant: STATUS_TONE.stopped,
  },
  PARTIAL: {
    label: t('common.partly_approved'),
    variant: STATUS_TONE.waiting,
  },
  CANCELLED: {
    label: t('common.cancelled'),
    variant: STATUS_TONE.stopped,
  },
  EXPIRED: {
    label: t('common.expired'),
    variant: STATUS_TONE.stopped,
  },
  COMPLETED: {
    label: t('common.loading_note_ready'),
    variant: STATUS_TONE.done,
  },
  SAP_PENDING: {
    label: t('common.creating_loading_note'),
    variant: STATUS_TONE.waiting,
  },
  SAP_RETRY: {
    label: t('common.sap_retry_needed'),
    variant: STATUS_TONE.waiting,
  },
  SAP_UNKNOWN: {
    label: t('common.checking_sap'),
    variant: STATUS_TONE.waiting,
  },
}

function fmt(date: string | null | undefined) {
  if (!date) return '—'

  return formatDate(new Date(date), {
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

    // A download opens its own request, so the language goes in the address.
    qs.set('language', currentLanguage())

    window.open('/api/registration-reports/export?' + qs.toString(), '_blank')
  }

  const columns: TableColumn<RegistrationReportRow>[] = [
    {
      key: 'registrationNumber',
      header: t('common.registration'),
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
      header: t('dashboard.do_po_number'),
      sortKey: 'documentNumber',
      width: '12%',
      skeleton: <SkeletonCell lines={2} width="75%" />,
      render: (row) => (
        <div>
          <p>{row.documentNumber}</p>
          {row.documentItem && (
            <p className="mt-1 text-xs text-stone-500">
              {t('dashboard.item', { documentItem: row.documentItem })}
            </p>
          )}
          {row.loadingNoteNumber && (
            <p className="mt-1 text-xs text-stone-500">
              {t('dashboard.ln', { loadingNoteNumber: row.loadingNoteNumber })}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'partnerName',
      header: t('common.customer_vendor'),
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
      header: t('common.request_date'),
      sortKey: 'requestedAt',
      width: '10%',
      skeleton: <SkeletonCell width="6rem" />,
      render: (row) => fmt(row.requestedAt),
    },
    {
      key: 'loadingDate',
      header: t('common.loading_date'),
      sortKey: 'loadingDate',
      width: '10%',
      skeleton: <SkeletonCell width="6rem" />,
      render: (row) => fmt(row.loadingDate),
    },
    {
      key: 'driverName',
      header: t('dashboard.driver_vehicle'),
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
      header: t('dashboard.planned_qty'),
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
      header: t('common.status'),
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
          aria-label={t('common.search_registrations')}
          placeholder={t('dashboard.search_registration_do_po_plate')}
          value={pagination.q}
          onChange={(e) => pagination.onSearchChange(e.target.value)}
          className="sm:max-w-sm"
        />

        <Select
          aria-label={t('common.registration_type')}
          value={type}
          onChange={(e) => updateParam({ type: e.target.value })}
        >
          <option value="">{t('dashboard.all_types')}</option>
          {registrationReportTypes.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </Select>

        <Select
          aria-label={t('common.status')}
          value={status}
          onChange={(e) => updateParam({ status: e.target.value })}
        >
          <option value="">{t('common.all_statuses')}</option>
          {registrationReportStatuses.map((s) => (
            <option key={s} value={s}>
              {STATUS_BADGE[s].label}
            </option>
          ))}
        </Select>

        {isInternal && options.data && options.data.plants.length > 0 && (
          <Select
            aria-label={t('common.plant')}
            value={plantId}
            onChange={(e) => updateParam({ plantId: e.target.value })}
          >
            <option value="">{t('common.all_plants')}</option>
            {options.data.plants.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        )}

        {isInternal && options.data && options.data.partners.length > 0 && (
          <Select
            aria-label={t('common.customer_vendor')}
            value={partnerId}
            onChange={(e) => updateParam({ partnerId: e.target.value })}
          >
            <option value="">{t('dashboard.all_partners')}</option>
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
          aria-label={t('dashboard.date_field')}
          value={dateField}
          onChange={(e) => updateParam({ dateField: e.target.value })}
        >
          <option value="request">{t('common.request_date')}</option>
          <option value="loading">{t('common.loading_date')}</option>
        </Select>
        <div className="w-40">
          <Input
            type="date"
            aria-label={t('dashboard.date_from')}
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => updateParam({ dateFrom: e.target.value })}
          />
        </div>
        <span className="text-sm text-stone-500">{t('common.to')}</span>
        <div className="w-40">
          <Input
            type="date"
            aria-label={t('dashboard.date_to')}
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => updateParam({ dateTo: e.target.value })}
          />
        </div>

        <div className="ml-auto flex items-center gap-2">
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={handleReset}>
              <RefreshCw className="size-3.5" />
              {t('common.reset')}
            </Button>
          )}

          <Button variant="outline" onClick={handleExport}>
            <FileDownload className="size-4" />
            {t('dashboard.export_excel')}
          </Button>
        </div>
      </div>

      {query.isError ? (
        <ErrorState
          message={t('dashboard.unable_to_load_registration_report')}
          onRetry={() => query.refetch()}
        />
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
          emptyMessage={t('dashboard.no_registration_records_found')}
        />
      )}
    </div>
  )
}
