import { t } from '@awb/i18n'
import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import {
  weighingQueueSortFields,
  weighingSteps,
  type WeighingQueueItem,
  type WeighingStep,
} from '@awb/contracts'
import { SkeletonCell, type TableColumn } from '@awb/ui'
import ErrorState from '@/components/ErrorState'
import { useAuth } from '@/hooks/auth'
import { useDebounce } from '@/hooks/useDebounce'
import { useNow } from '@/hooks/useNow'
import { usePagination } from '@/hooks/usePagination'
import { useSorting } from '@/hooks/useSorting'
import { useWeighingQueue } from '@/hooks/weighbridge'
import { Button } from '@/ui/Button'
import { PageHeader } from '@/ui/Card'
import { FormSuccess, Input } from '@/ui/Field'
import { Contactless, Scale, Search } from '@/ui/icons'
import { Table } from '@/ui/Table'
import { getErrorMessage } from '@/utils/errorHandler'
import { formatKg } from '@/utils/weighbridge'
import { CancelTruckButton } from './_components/CancelTruckButton'
import { LoadCell } from './_components/LoadCell'
import { PcWeighbridge } from './_components/PcWeighbridge'
import { STEP, StepTabs } from './_components/StepTabs'
import { TruckOnScale } from './_components/TruckOnScale'
import { WaitCell } from './_components/WaitCell'

function parseStep(value: string | null): WeighingStep {
  return weighingSteps.find((step) => step === value) ?? 'FIRST'
}

export default function ListWeighbridge() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const pagination = usePagination()
  const search = useDebounce(pagination.q, 300)
  const now = useNow(30_000)
  const { user } = useAuth()
  const isAdmin = user?.role === 'ADMIN'
  const [cancelled, setCancelled] = useState<string | null>(null)

  const { sortBy, sortDirection, sorting } = useSorting(
    weighingQueueSortFields,
    'registeredAt',
    'asc',
  )

  const step = parseStep(params.get('step'))
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const saved = (location.state as { saved?: string } | null)?.saved
  const isSecond = step === 'SECOND'
  // Load takes the width the other columns leave, so the columns always add up to 100%.
  const actionWidth = isAdmin ? 18 : 14
  const loadWidth = 100 - 16 - 17 - 15 - actionWidth - (isSecond ? 13 : 0)

  const query = useWeighingQueue({
    step,
    page: pagination.page,
    limit: pagination.limit,
    search: search || undefined,
    from: from || undefined,
    to: to || undefined,
    sortBy,
    sortDirection,
  })

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params)

    if (value) next.set(key, value)
    else next.delete(key)

    next.set('page', '1')
    setParams(next, { replace: true })
  }

  // Each step sorts by its own waiting time, so switching steps goes back to oldest first.
  const setStep = (value: WeighingStep) => {
    const next = new URLSearchParams(params)

    next.set('step', value)
    next.set('page', '1')
    next.delete('sortBy')
    next.delete('sortDirection')
    setParams(next, { replace: true })
  }

  // The 15 s refresh runs in the background; only a new page, sort or filter shows as loading.
  const changing = query.isFetching && query.isPlaceholderData

  const open = (row: WeighingQueueItem) => navigate(`/weighbridge/${row.registrationId}`)

  const columns: TableColumn<WeighingQueueItem>[] = [
    {
      key: 'plateNumber',
      header: t('common.truck'),
      sortKey: 'plateNumber',
      width: '16%',
      skeleton: <SkeletonCell lines={2} width="70%" />,
      render: (row) => (
        <div className="min-w-0">
          <p className="text-base font-semibold text-stone-900">{row.plateNumber}</p>
          <p className="mt-0.5 font-mono text-xs text-stone-500">{row.registrationNumber}</p>
          {row.cardNumber && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-stone-600">
              <Contactless aria-label={t('common.rfid_card')} className="size-3.5 text-stone-400" />
              <span className="truncate font-mono">{row.cardNumber}</span>
            </p>
          )}
          {row.queueTicketNumber && (
            <p className="mt-0.5 truncate text-xs text-stone-600">
              {t('common.queue')} <span className="font-mono">{row.queueTicketNumber}</span>
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'driverName',
      header: t('common.driver_transporter'),
      sortKey: 'driverName',
      width: '17%',
      skeleton: <SkeletonCell lines={2} width="75%" />,
      render: (row) => (
        <div className="min-w-0">
          <p className="line-clamp-1 text-stone-900">{row.driverName || '—'}</p>
          <p className="mt-0.5 line-clamp-1 text-xs text-stone-500">
            {row.transporterName || row.transporterCode || t('common.no_transporter')}
          </p>
        </div>
      ),
    },
    {
      key: 'load',
      header: t('common.load'),
      width: `${loadWidth}%`,
      skeleton: <SkeletonCell lines={2} width="85%" />,
      render: (row) => <LoadCell row={row} />,
    },
    ...(isSecond
      ? [
          {
            key: 'firstWeight',
            header: t('weighbridge.1st_weight'),
            align: 'right' as const,
            width: '13%',
            skeleton: <SkeletonCell lines={2} width="60%" />,
            render: (row: WeighingQueueItem) => (
              <div>
                <p className="font-semibold text-stone-900 tabular-nums">
                  {formatKg(row.firstWeightKg)} kg
                </p>
                <p className="mt-0.5 font-mono text-xs text-stone-500">
                  {[row.firstWeighbridge, row.weighingNumber].filter(Boolean).join(' · ')}
                </p>
              </div>
            ),
          },
        ]
      : []),
    {
      key: 'waiting',
      header: t('weighbridge.waiting_2'),
      sortKey: isSecond ? 'firstWeighedAt' : 'registeredAt',
      sortHint: isSecond
        ? t('weighbridge.sort_by_first_weight_time')
        : t('weighbridge.sort_by_registration_time'),
      width: '15%',
      skeleton: <SkeletonCell lines={2} width="60%" />,
      render: (row) => <WaitCell row={row} now={now} />,
    },
    {
      key: 'action',
      header: '',
      align: 'right',
      width: `${actionWidth}%`,
      skeleton: <SkeletonCell width="6rem" />,
      render: (row) => (
        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
          {isAdmin && <CancelTruckButton row={row} onCancelled={setCancelled} />}
          <Button size="sm" icon={<Scale className="size-4" />} onClick={() => open(row)}>
            {STEP[row.step].title}
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('common.weighbridge')}
        subtitle={t('weighbridge.find_the_truck')}
        action={
          query.data && (
            <PcWeighbridge weighbridge={query.data.weighbridge} pcIp={query.data.pcIp} />
          )
        }
      />

      <FormSuccess message={cancelled ?? saved ?? null} />

      {query.data?.weighbridge && query.data.onScale && (
        <TruckOnScale weighbridge={query.data.weighbridge} truck={query.data.onScale} now={now} />
      )}

      <StepTabs step={step} counts={query.data?.counts} onChange={setStep} />

      <div className="flex flex-wrap items-center gap-3">
        <Input
          aria-label={t('weighbridge.search_trucks')}
          placeholder={t('weighbridge.search_plate_card_po_do')}
          leadingIcon={<Search className="size-4" />}
          value={pagination.q}
          onChange={(event) => pagination.onSearchChange(event.target.value)}
          className="sm:w-80"
        />
        <div className="flex items-center gap-2 text-sm text-stone-600">
          <Input
            type="date"
            aria-label={t('common.from_date')}
            value={from}
            max={to || undefined}
            onChange={(event) => setFilter('from', event.target.value)}
          />
          <span>–</span>
          <Input
            type="date"
            aria-label={t('common.to_date')}
            value={to}
            min={from || undefined}
            onChange={(event) => setFilter('to', event.target.value)}
          />
        </div>
        {query.dataUpdatedAt > 0 && (
          <p className="ml-auto flex items-center gap-1.5 text-xs text-stone-500">
            <span
              className={`size-1.5 rounded-full bg-emerald-500 ${query.isFetching ? 'animate-pulse' : ''}`}
            />
            {t('weighbridge.updated')}{' '}
            {new Date(query.dataUpdatedAt).toLocaleTimeString('en-GB', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}{' '}
            {t('weighbridge.refreshes_every_15_s')}
          </p>
        )}
      </div>

      {query.isError ? (
        <ErrorState
          message={getErrorMessage(query.error, t('weighbridge.unable_to_load_the_weighbridge'))}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <Table
          columns={columns}
          data={query.data?.items ?? []}
          keyExtractor={(row) => row.registrationId}
          isLoading={query.isPending}
          minWidth={isAdmin ? '72rem' : '64rem'}
          onRowClick={open}
          sorting={{
            ...sorting,
            isLoading: changing,
          }}
          pagination={{
            ...pagination,
            total: query.data?.total ?? 0,
            isLoading: changing,
          }}
          emptyMessage={STEP[step].empty}
          emptyDescription={STEP[step].emptyHint}
        />
      )}
    </div>
  )
}
