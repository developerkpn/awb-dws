import { t } from '@awb/i18n'
import { Fragment, useRef, useState, type SyntheticEvent } from 'react'
import { isWithinOneMonthRange, type WeighingListReportQuery } from '@awb/contracts'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import { useMasterList } from '@/hooks/master'
import {
  fetchFullWeighingListReport,
  useQStandardOptions,
  useWeighingListReport,
} from '@/hooks/report'
import { Button } from '@/ui/Button'
import { PageHeader } from '@/ui/Card'
import { Field, FormError, Input } from '@/ui/Field'
import { Modal } from '@/ui/Modal'
import { ArrowLeft, Download, Print } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import {
  DEFAULT_WEIGHING_OPTIONS,
  downloadCsv,
  downloadReportHtml,
  formatReportDate,
  getWeighingColumns,
  groupWeighingRows,
  sumRows,
  today,
  WEIGHING_OPTIONS,
  weighingCsv,
} from '@/utils/report'
import type {
  WeighingFormState,
  WeighingGroupBy,
  WeighingLookupKind,
  WeighingOptionKey,
} from '@/types/report'

const INITIAL: WeighingFormState = {
  useDateFilter: true,
  from: today(),
  to: today(),
  timeFrom: '',
  timeTo: '',
  direction: 'INBOUND',
  plateRegion: 'KALBAR',
  referenceNumber: '',
  commodityCode: '',
  relationCode: '',
  estate: '',
  doNumber: '',
  contractNumber: '',
  transporterCode: '',
  licenseNumber: '',
  plateNumber: '',
  tankerNumber: '',
  tankerOnly: false,
  qStandardOnly: false,
  qStandard: '',
  nonQStandardOnly: false,
  warehouseOnly: false,
  includeOpen: false,
  includeNotWeighed: false,
}

const CELL = 'border border-stone-300 px-2 py-1 whitespace-nowrap'

const REPORT_TITLES: Record<WeighingFormState['direction'], string> = {
  ALL: t('report.weighing_list'),
  INBOUND: t('report.weighing_list_of_goods_receive'),
  OUTBOUND: t('report.weighing_list_of_goods_issue'),
}

const DIRECTION_LABELS: Record<WeighingFormState['direction'], string> = {
  ALL: t('report.all'),
  INBOUND: t('report.goods_receive'),
  OUTBOUND: t('report.goods_issue'),
}

function isOptionDisabled(key: WeighingOptionKey, direction: WeighingFormState['direction']) {
  return (
    (direction === 'INBOUND' && key === 'soNumber') ||
    (direction === 'OUTBOUND' && key === 'poNumber')
  )
}

const LOOKUP_MASTER: Record<
  Exclude<WeighingLookupKind, 'qStandard'>,
  'commodity' | 'relation' | 'estate' | 'contract' | 'transporter' | 'driver' | 'vehicle' | 'tanker'
> = {
  commodity: 'commodity',
  relation: 'relation',
  estate: 'estate',
  doNumber: 'contract',
  contractNumber: 'contract',
  transporter: 'transporter',
  driver: 'driver',
  vehicle: 'vehicle',
  tanker: 'tanker',
}

const LOOKUP_TITLE: Record<WeighingLookupKind, string> = {
  commodity: t('report.choose_commodity_2'),
  relation: t('report.choose_relation'),
  estate: t('report.choose_estate'),
  doNumber: t('report.choose_do_no'),
  contractNumber: t('report.choose_contract_no'),
  transporter: t('report.choose_transporter_2'),
  driver: t('report.choose_driver_licence_no'),
  vehicle: t('report.choose_truck_number'),
  tanker: t('report.choose_tanker'),
  qStandard: t('report.choose_q_standard'),
}

function WeighingLookupModal({
  kind,
  onSelect,
  onClose,
}: {
  kind: WeighingLookupKind
  onSelect: (value: string) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const isQStandard = kind === 'qStandard'

  const masterQuery = useMasterList(
    isQStandard ? 'commodity' : LOOKUP_MASTER[kind],
    {
      page: 1,
      limit: 50,
      search: search.trim() || undefined,
    },
    !isQStandard,
  )

  const qStandardQuery = useQStandardOptions(search, isQStandard)
  const isLoading = isQStandard ? qStandardQuery.isLoading : masterQuery.isLoading

  const items = isQStandard
    ? (qStandardQuery.data ?? []).map((val) => ({
        value: val,
        primary: val,
        secondary: 'Q.Standard',
      }))
    : (masterQuery.data?.items ?? [])
        .map((row) => {
          if ((kind === 'commodity' || kind === 'relation') && 'code' in row && 'name' in row) {
            return {
              value: row.code,
              primary: row.code,
              secondary: row.name,
            }
          }

          if (kind === 'estate' && 'code' in row && 'name' in row) {
            return {
              value: row.name,
              primary: row.code,
              secondary: row.name,
            }
          }

          if (kind === 'doNumber' && 'doNumber' in row) {
            return {
              value: row.doNumber,
              primary: row.doNumber,
              secondary: row.contractNumber ?? '—',
            }
          }

          if (kind === 'contractNumber' && 'doNumber' in row && row.contractNumber) {
            return {
              value: row.contractNumber,
              primary: row.contractNumber,
              secondary: row.doNumber,
            }
          }

          if (kind === 'transporter' && 'code' in row && 'name' in row) {
            return {
              value: row.code,
              primary: row.code,
              secondary: row.name,
            }
          }

          if (kind === 'driver' && 'licenseNumber' in row) {
            return {
              value: row.licenseNumber,
              primary: row.licenseNumber,
              secondary: row.name,
            }
          }

          if (kind === 'vehicle' && 'plateNumber' in row) {
            return {
              value: row.plateNumber,
              primary: row.plateNumber,
              secondary: row.transporterName ?? row.transporterCode ?? '—',
            }
          }

          if (kind === 'tanker' && 'number' in row && 'truckNumber' in row) {
            return {
              value: row.number,
              primary: row.number,
              secondary: row.truckNumber ?? '—',
            }
          }

          return null
        })
        .filter(
          (item): item is { value: string; primary: string; secondary: string } => item !== null,
        )

  return (
    <Modal onClose={onClose} title={LOOKUP_TITLE[kind]} size="lg">
      <div className="space-y-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('report.search_code_or_name')}
          autoFocus
        />
        <div className="max-h-72 overflow-y-auto rounded-lg border border-stone-200">
          {isLoading ? (
            <div className="p-4 text-center text-sm text-stone-500">{t('report.loading')}</div>
          ) : !items.length ? (
            <div className="p-4 text-center text-sm text-stone-500">
              {t('report.no_data_found')}
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-stone-50 text-stone-600">
                <tr>
                  <th className="border-b border-stone-200 px-3 py-2 font-semibold">
                    {t('report.code_number')}
                  </th>
                  <th className="border-b border-stone-200 px-3 py-2 font-semibold">
                    {t('report.description')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {items.map((item) => (
                  <tr
                    key={`${item.value}-${item.secondary}`}
                    className="cursor-pointer hover:bg-brand-50"
                    onClick={() => {
                      onSelect(item.value)
                      onClose()
                    }}
                  >
                    <td className="px-3 py-2 font-medium text-stone-900">{item.primary}</td>
                    <td className="px-3 py-2 text-stone-600">{item.secondary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Modal>
  )
}

export default function WeighingListReport() {
  const [form, setForm] = useState(INITIAL)
  const [mode, setMode] = useState<'filter' | 'preview'>('filter')
  const [applied, setApplied] = useState<WeighingListReportQuery | null>(null)

  const [appliedDirection, setAppliedDirection] =
    useState<WeighingFormState['direction']>('INBOUND')

  const [formError, setFormError] = useState<string | null>(null)
  const [lookupKind, setLookupKind] = useState<WeighingLookupKind | null>(null)
  const [visible, setVisible] = useState<WeighingOptionKey[]>(DEFAULT_WEIGHING_OPTIONS)
  const [groupBy, setGroupBy] = useState<WeighingGroupBy>('NONE')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(100)
  const [exporting, setExporting] = useState(false)
  const reportRef = useRef<HTMLDivElement>(null)
  const query = useWeighingListReport(applied)
  const report = query.data

  const totalRows = report?.totals.rowCount ?? 0
  const effectivePageSize = pageSize === 0 ? Math.max(1, totalRows) : pageSize
  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(totalRows / effectivePageSize))
  const currentPage = Math.min(report?.page ?? page, totalPages)
  const rowOffset = pageSize === 0 ? 0 : (currentPage - 1) * effectivePageSize
  const pagedRows = report?.rows ?? []

  const changePage = (nextPage: number, nextPageSize = pageSize) => {
    setPage(nextPage)
    setPageSize(nextPageSize)

    setApplied((current) =>
      current
        ? {
            ...current,
            page: nextPage,
            pageSize: nextPageSize,
          }
        : current,
    )
  }

  const selectedSet = new Set(visible)

  const columns = getWeighingColumns(appliedDirection).filter((column) =>
    column.visible(selectedSet),
  )

  const weighingSpan = columns.filter((column) => column.group === 'weighing').length

  const enabledOptions = WEIGHING_OPTIONS.filter(
    (option) => !isOptionDisabled(option.key, form.direction),
  )

  const allSelected = enabledOptions.every((option) => selectedSet.has(option.key))

  const set = <K extends keyof WeighingFormState>(key: K, value: WeighingFormState[K]) =>
    setForm((current) => ({
      ...current,
      [key]: value,
    }))

  const changeDirection = (direction: WeighingFormState['direction']) => {
    set('direction', direction)
    setVisible((current) => current.filter((key) => !isOptionDisabled(key, direction)))
  }

  const toggle = (key: WeighingOptionKey) => {
    if (isOptionDisabled(key, form.direction)) return

    setVisible((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    )
  }

  const toggleAllColumns = () =>
    setVisible(allSelected ? [] : enabledOptions.map((option) => option.key))

  const submit = (event: SyntheticEvent) => {
    event.preventDefault()

    if (form.useDateFilter) {
      if (!form.from || !form.to) return setFormError(t('report.enter_the_start_and_end'))

      if (form.to < form.from) return setFormError(t('report.the_end_date_must_be'))

      if (!isWithinOneMonthRange(form.from, form.to))
        return setFormError(t('report.the_date_range_cannot_exceed'))
    }

    setFormError(null)
    setPage(1)
    setAppliedDirection(form.direction)

    setApplied({
      ...form,
      from: form.useDateFilter ? form.from : undefined,
      to: form.useDateFilter ? form.to : undefined,
      timeFrom: form.useDateFilter && form.timeFrom ? form.timeFrom : undefined,
      timeTo: form.useDateFilter && form.timeTo ? form.timeTo : undefined,
      qStandard: form.qStandardOnly && form.qStandard ? form.qStandard : undefined,
      page: 1,
      pageSize,
    })

    setMode('preview')
  }

  return (
    <div className="space-y-6">
      {mode === 'filter' && (
        <div className="no-print">
          <PageHeader
            title={t('common.weighing_list')}
            subtitle={t('report.weighing_list_daily_transactions_filter')}
          />
        </div>
      )}

      {mode === 'filter' ? (
        <form
          onSubmit={submit}
          className="no-print space-y-5 rounded-2xl border border-stone-200 p-5"
        >
          <div className="flex flex-wrap gap-8 border-b border-stone-200 pb-4">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-stone-600">{t('report.report_type_2')}</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['ALL', t('common.all')],
                    ['INBOUND', t('report.goods_receive')],
                    ['OUTBOUND', t('report.goods_issue')],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="direction"
                      checked={form.direction === value}
                      onChange={() => changeDirection(value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-stone-600">{t('report.plate_kb_non_kb')}</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['ALL', t('common.all')],
                    ['KALBAR', 'KB'],
                    ['NON_KALBAR', t('report.non_kb')],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="plateRegion"
                      checked={form.plateRegion === value}
                      onChange={() => set('plateRegion', value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-stone-600">{t('report.group_by')}</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['NONE', t('common.none')],
                    ['COMMODITY', t('report.commodity')],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="groupBy"
                      checked={groupBy === value}
                      onChange={() => setGroupBy(value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <label className="flex w-fit items-center gap-2 text-sm font-medium text-stone-700">
              <input
                type="checkbox"
                checked={form.useDateFilter}
                onChange={(e) => set('useDateFilter', e.target.checked)}
              />
              {t('report.on_date')}
            </label>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <Field label={t('report.from_date_2')} required={form.useDateFilter}>
                <Input
                  type="date"
                  disabled={!form.useDateFilter}
                  value={form.from}
                  onChange={(e) => set('from', e.target.value)}
                />
              </Field>
              <Field label={t('report.time')}>
                <Input
                  type="time"
                  disabled={!form.useDateFilter}
                  value={form.timeFrom}
                  onChange={(e) => set('timeFrom', e.target.value)}
                />
              </Field>
              <Field
                label={t('report.to_date_2')}
                required={form.useDateFilter}
                hint={t('report.up_to_1_month')}
              >
                <Input
                  type="date"
                  disabled={!form.useDateFilter}
                  value={form.to}
                  onChange={(e) => set('to', e.target.value)}
                />
              </Field>
              <Field label={t('report.time')}>
                <Input
                  type="time"
                  disabled={!form.useDateFilter}
                  value={form.timeTo}
                  onChange={(e) => set('timeTo', e.target.value)}
                />
              </Field>

              <Field label={t('common.ref_no')}>
                <Input
                  placeholder="EUK1..."
                  value={form.referenceNumber}
                  onChange={(e) => set('referenceNumber', e.target.value)}
                />
              </Field>
              <Field label={t('common.commodity_2')}>
                <div className="flex gap-1.5">
                  <Input
                    placeholder="8010-10.11102"
                    value={form.commodityCode}
                    onChange={(e) => set('commodityCode', e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupKind('commodity')}
                  >
                    ..
                  </Button>
                </div>
              </Field>
              <Field label={t('report.do_no')}>
                <div className="flex gap-1.5">
                  <Input value={form.doNumber} onChange={(e) => set('doNumber', e.target.value)} />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupKind('doNumber')}
                  >
                    ..
                  </Button>
                </div>
              </Field>
              <Field label={t('report.contract_no_2')}>
                <div className="flex gap-1.5">
                  <Input
                    value={form.contractNumber}
                    onChange={(e) => set('contractNumber', e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupKind('contractNumber')}
                  >
                    ..
                  </Button>
                </div>
              </Field>

              <Field label={t('common.transporter_2')}>
                <div className="flex gap-1.5">
                  <Input
                    value={form.transporterCode}
                    onChange={(e) => set('transporterCode', e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupKind('transporter')}
                  >
                    ..
                  </Button>
                </div>
              </Field>
              <Field label={t('common.driver_licence_no_2')}>
                <div className="flex gap-1.5">
                  <Input
                    value={form.licenseNumber}
                    onChange={(e) => set('licenseNumber', e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupKind('driver')}
                  >
                    ..
                  </Button>
                </div>
              </Field>
              <Field label={t('common.truck_number')}>
                <div className="flex gap-1.5">
                  <Input
                    value={form.plateNumber}
                    onChange={(e) => set('plateNumber', e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupKind('vehicle')}
                  >
                    ..
                  </Button>
                </div>
              </Field>
              <Field label={t('common.relation')}>
                <div className="flex gap-1.5">
                  <Input
                    value={form.relationCode}
                    onChange={(e) => set('relationCode', e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupKind('relation')}
                  >
                    ..
                  </Button>
                </div>
              </Field>
              <Field label={t('common.estate_2')}>
                <div className="flex gap-1.5">
                  <Input value={form.estate} onChange={(e) => set('estate', e.target.value)} />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupKind('estate')}
                  >
                    ..
                  </Button>
                </div>
              </Field>
              <Field label={t('report.tanker')}>
                <div className="flex gap-1.5">
                  <Input
                    value={form.tankerNumber}
                    onChange={(e) => set('tankerNumber', e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupKind('tanker')}
                  >
                    ..
                  </Button>
                </div>
              </Field>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-sm text-stone-700">
                  <input
                    type="checkbox"
                    checked={form.tankerOnly}
                    onChange={(e) => set('tankerOnly', e.target.checked)}
                  />
                  {t('report.tankers_only')}
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1 text-sm text-stone-700">
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.qStandardOnly}
                    onChange={(e) => {
                      const checked = e.target.checked

                      setForm((current) => ({
                        ...current,
                        qStandardOnly: checked,
                        nonQStandardOnly: checked ? false : current.nonQStandardOnly,
                      }))
                    }}
                  />
                  {t('report.q_standard')}
                </label>
                <Input
                  disabled={!form.qStandardOnly}
                  className="w-36"
                  value={form.qStandard}
                  onChange={(e) => set('qStandard', e.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLookupKind('qStandard')}
                >
                  ..
                </Button>
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.nonQStandardOnly}
                  onChange={(e) => {
                    const checked = e.target.checked

                    setForm((current) => ({
                      ...current,
                      nonQStandardOnly: checked,
                      qStandardOnly: checked ? false : current.qStandardOnly,
                    }))
                  }}
                />
                {t('report.non_q_standard')}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.warehouseOnly}
                  onChange={(e) => set('warehouseOnly', e.target.checked)}
                />
                {t('report.warehouse')}
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={allSelected} onChange={toggleAllColumns} />
                {t('report.check_uncheck_all')}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.includeOpen}
                  onChange={(e) => set('includeOpen', e.target.checked)}
                />
                {t('report.include_trucks_not_weighed_out_2')}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.includeNotWeighed}
                  onChange={(e) => set('includeNotWeighed', e.target.checked)}
                />
                {t('report.include_trucks_without_a_1st')}
              </label>
            </div>
            <Button type="submit" isLoading={query.isFetching}>
              {t('report.process_2')}
            </Button>
          </div>

          <details open>
            <summary className="cursor-pointer text-sm font-medium text-stone-700">
              {t('report.columns_of', {
                count: visible.length,
                count2: WEIGHING_OPTIONS.length,
              })}
            </summary>
            <div className="mt-3 grid grid-flow-col grid-rows-10 gap-x-6 gap-y-2">
              {WEIGHING_OPTIONS.map((option) => {
                const disabled = isOptionDisabled(option.key, form.direction)

                return (
                  <label
                    key={option.key}
                    className={`flex items-center gap-2 text-sm ${
                      disabled ? 'cursor-not-allowed text-stone-400' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={!disabled && visible.includes(option.key)}
                      onChange={() => toggle(option.key)}
                    />
                    {option.label}
                  </label>
                )
              })}
            </div>
          </details>

          <FormError message={formError} />
        </form>
      ) : (
        <section className="space-y-4">
          <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                size="sm"
                icon={<ArrowLeft />}
                onClick={() => setMode('filter')}
              >
                {t('report.change_filter')}
              </Button>
              <p className="text-xs text-stone-600">
                <strong className="text-stone-900">{DIRECTION_LABELS[appliedDirection]}</strong> ·{' '}
                {applied?.useDateFilter && applied.from && applied.to
                  ? `${formatReportDate(applied.from)} s/d ${formatReportDate(applied.to)}`
                  : t('report.all_dates_2')}
                {report && (
                  <>
                    {' '}
                    ·{' '}
                    <strong className="text-stone-900">
                      {t('report.records', { rowCount: report.totals.rowCount })}
                    </strong>
                  </>
                )}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={<Download />}
                isLoading={exporting}
                disabled={!report?.rows.length || columns.length === 0}
                onClick={async () => {
                  if (!report || !applied) return

                  setExporting(true)

                  try {
                    const full =
                      report.totals.rowCount > report.rows.length
                        ? await fetchFullWeighingListReport(applied)
                        : report

                    downloadCsv(
                      `weighing-list-${full.from ?? 'all'}-${full.to ?? 'all'}.csv`,
                      weighingCsv(columns, full.rows, full.totals, groupBy),
                    )
                  } finally {
                    setExporting(false)
                  }
                }}
              >
                {t('report.export_csv')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<Download />}
                disabled={!report?.rows.length || columns.length === 0}
                onClick={() =>
                  report &&
                  downloadReportHtml(
                    `weighing-list-${report.from ?? 'all'}-${report.to ?? 'all'}.html`,
                    REPORT_TITLES[appliedDirection],
                    reportRef.current,
                  )
                }
              >
                {t('report.export_html')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<Print />}
                disabled={!report}
                onClick={() => window.print()}
              >
                {t('common.print')}
              </Button>
            </div>
          </div>

          {query.isPending && <LoadingState message={t('report.loading_the_weighing_report')} />}

          {query.isError && (
            <ErrorState
              message={getErrorMessage(query.error, t('report.unable_to_load_the_report'))}
              onRetry={() => void query.refetch()}
            />
          )}

          {report && (
            <div
              ref={reportRef}
              className="print-area space-y-2 rounded-2xl border border-stone-200 bg-white p-5"
            >
              <h2 className="text-lg font-bold text-stone-900">
                {REPORT_TITLES[appliedDirection]}
              </h2>
              <div className="text-sm text-stone-800">
                <p>
                  {report.plant.companyName} ({report.plant.companyCode})
                </p>
                <p>
                  {report.plant.locationName
                    ? `${report.plant.locationName} (${report.plant.locationCode})`
                    : report.plant.locationCode}
                </p>
                {report.plant.address && (
                  <p className="text-xs text-stone-600">{report.plant.address}</p>
                )}
              </div>
              <div className="pt-1 text-xs text-stone-700">
                <p>
                  {t('report.selected_date')}{' '}
                  <strong>
                    {report.from && report.to
                      ? t('report.to_with_from_and_to', {
                          from: formatReportDate(report.from),
                          to: formatReportDate(report.to),
                        })
                      : t('report.all_dates')}
                  </strong>
                </p>
                <p>
                  {t('report.report_date')}{' '}
                  <strong>{formatReportDate(report.plant.generatedAt)}</strong>
                </p>
              </div>

              <div className="print-unbounded overflow-x-auto pt-2">
                <table className="min-w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-stone-100">
                    {weighingSpan > 0 ? (
                      <>
                        <tr className="bg-stone-100">
                          <th rowSpan={2} className={CELL}>
                            {t('report.no')}
                          </th>
                          {(() => {
                            let renderedGroup = false

                            return columns.map((column) => {
                              if (column.group === 'weighing') {
                                if (renderedGroup) return null

                                renderedGroup = true

                                return (
                                  <th key="weighing-group" colSpan={weighingSpan} className={CELL}>
                                    {t('report.weighing_in_out')}
                                  </th>
                                )
                              }

                              return (
                                <th key={column.key} rowSpan={2} className={CELL}>
                                  {column.label}
                                </th>
                              )
                            })
                          })()}
                        </tr>
                        <tr className="bg-stone-100">
                          {columns
                            .filter((column) => column.group === 'weighing')
                            .map((column) => (
                              <th key={column.key} className={CELL}>
                                {column.label}
                              </th>
                            ))}
                        </tr>
                      </>
                    ) : (
                      <tr className="bg-stone-100">
                        <th className={CELL}>{t('report.no')}</th>
                        {columns.map((column) => (
                          <th key={column.key} className={CELL}>
                            {column.label}
                          </th>
                        ))}
                      </tr>
                    )}
                  </thead>
                  <tbody>
                    {report.rows.length === 0 && (
                      <tr>
                        <td className={`${CELL} text-center`} colSpan={columns.length + 1}>
                          {t('report.no_weighings_in_this_period')}
                        </td>
                      </tr>
                    )}
                    {groupWeighingRows(pagedRows, groupBy).map((group) => {
                      const totals = sumRows(group.rows)

                      return (
                        <Fragment key={group.title || 'all'}>
                          {group.title && (
                            <tr className="bg-stone-50 font-semibold">
                              <td className={CELL} colSpan={columns.length + 1}>
                                {group.title}
                              </td>
                            </tr>
                          )}
                          {group.rows.map((row, index) => (
                            <tr key={row.referenceNumber}>
                              <td className={`${CELL} text-right`}>
                                {(groupBy === 'NONE' ? rowOffset : 0) + index + 1}
                              </td>
                              {columns.map((column) => (
                                <td
                                  key={column.key}
                                  className={`${CELL} ${column.align === 'right' ? 'text-right' : ''}`}
                                >
                                  {column.value(row)}
                                </td>
                              ))}
                            </tr>
                          ))}
                          {group.title && (
                            <tr className="font-semibold">
                              <td className={CELL}>{t('common.subtotal')}</td>
                              {columns.map((column) => (
                                <td
                                  key={column.key}
                                  className={`${CELL} ${column.align === 'right' ? 'text-right' : ''}`}
                                >
                                  {column.total?.(totals) ?? ''}
                                </td>
                              ))}
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                  {report.rows.length > 0 && (
                    <tfoot>
                      <tr className="bg-stone-100 font-bold">
                        <td className={CELL}>T O T A L</td>
                        {columns.map((column) => (
                          <td
                            key={column.key}
                            className={`${CELL} ${column.align === 'right' ? 'text-right' : ''}`}
                          >
                            {column.total?.(report.totals) ?? ''}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              {report.truncated && (
                <p className="no-print rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {t('report.without_a_date_filter_only')}
                </p>
              )}

              {report.rows.length > 0 && (
                <div className="no-print flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-stone-600">
                  <div className="flex items-center gap-2">
                    <span>{t('report.show')}</span>
                    <select
                      className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs text-stone-800"
                      value={pageSize}
                      onChange={(e) => changePage(1, Number(e.target.value))}
                    >
                      <option value={100}>{t('report.100_page')}</option>
                      <option value={200}>{t('report.200_page')}</option>
                      <option value={500}>{t('report.500_page')}</option>
                      <option value={0}>{t('report.all_with_total_rows', { totalRows })}</option>
                    </select>
                    <span>
                      {t('report.showing_of_rows', {
                        rowOffset: rowOffset + 1,
                        rowOffset2: Math.min(rowOffset + pagedRows.length, totalRows),
                        totalRows,
                      })}
                    </span>
                  </div>
                  {totalPages > 1 && (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={currentPage <= 1 || query.isFetching}
                        onClick={() => changePage(currentPage - 1)}
                      >
                        {t('report.prev')}
                      </Button>
                      <span>
                        {t('report.page', {
                          currentPage,
                          totalPages,
                        })}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={currentPage >= totalPages || query.isFetching}
                        onClick={() => changePage(currentPage + 1)}
                      >
                        {t('common.next')}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-3 gap-8 pt-10 text-center text-xs text-stone-800">
                <div>
                  <p className="font-semibold">{t('report.prepared_by')}</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-600" />
                  <p className="mt-1 font-semibold">{report.plant.generatedBy}</p>
                </div>
                <div>
                  <p className="font-semibold">{t('report.checked_by')}</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-600" />
                </div>
                <div>
                  <p className="font-semibold">{t('report.approved_by')}</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-600" />
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {lookupKind && (
        <WeighingLookupModal
          kind={lookupKind}
          onSelect={(value) => {
            if (lookupKind === 'commodity') set('commodityCode', value)
            else if (lookupKind === 'relation') set('relationCode', value)
            else if (lookupKind === 'estate') set('estate', value)
            else if (lookupKind === 'doNumber') set('doNumber', value)
            else if (lookupKind === 'contractNumber') set('contractNumber', value)
            else if (lookupKind === 'transporter') set('transporterCode', value)
            else if (lookupKind === 'driver') set('licenseNumber', value)
            else if (lookupKind === 'tanker') set('tankerNumber', value)
            else if (lookupKind === 'qStandard') {
              setForm((current) => ({
                ...current,
                qStandardOnly: true,
                nonQStandardOnly: false,
                qStandard: value,
              }))
            } else set('plateNumber', value)
          }}
          onClose={() => setLookupKind(null)}
        />
      )}
    </div>
  )
}
