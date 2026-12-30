import { t } from '@awb/i18n'
import { useRef, useState, type SyntheticEvent } from 'react'
import { isWithinOneMonthRange, type La1ReportQuery } from '@awb/contracts'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import { useMasterList } from '@/hooks/master'
import { useLa1Report } from '@/hooks/report'
import type { La1Column, La1LookupKind, La1OptionKey, ReportDirection } from '@/types/report'
import { Button } from '@/ui/Button'
import { PageHeader } from '@/ui/Card'
import { Field, FormError, Input } from '@/ui/Field'
import { Modal } from '@/ui/Modal'
import { ArrowLeft, Download, Print } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import {
  downloadCsv,
  downloadReportHtml,
  formatKg,
  formatReportDate,
  toCsv,
  today,
} from '@/utils/report'

function formatReportTimeHm(value: string | null | undefined) {
  if (!value) return ''

  return new Date(value).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

const LA1_OPTIONS: Array<{ key: La1OptionKey; label: string; defaultChecked: boolean }> = [
  {
    key: 'truckNumber',
    label: t('report.truck_number'),
    defaultChecked: true,
  },
  {
    key: 'transporterName',
    label: t('report.transporter_name'),
    defaultChecked: true,
  },
  {
    key: 'weighingTime',
    label: t('report.weighing_time'),
    defaultChecked: true,
  },
  {
    key: 'doNumber',
    label: t('report.do_no_2'),
    defaultChecked: true,
  },
  {
    key: 'netUpToDate',
    label: t('report.net_u_today'),
    defaultChecked: false,
  },
  {
    key: 'receivedUpToDate',
    label: t('report.received_u_today'),
    defaultChecked: false,
  },
  {
    key: 'grossTare',
    label: t('report.gross_tare'),
    defaultChecked: true,
  },
]

const DEFAULT_SELECTED: La1OptionKey[] = LA1_OPTIONS.filter((o) => o.defaultChecked).map(
  (o) => o.key,
)

const COLUMNS: La1Column[] = [
  {
    key: 'reportDate',
    label: t('report.date'),
    visible: () => true,
    value: (r) => formatReportDate(r.reportDate),
  },
  {
    key: 'referenceNumber',
    label: t('report.reference_no'),
    visible: () => true,
    value: (r) => r.referenceNumber,
  },
  {
    key: 'plateNumber',
    label: t('report.truck_no'),
    visible: (s) => s.has('truckNumber'),
    value: (r) => r.plateNumber,
  },
  {
    key: 'firstWeighedAt',
    label: t('report.in'),
    group: 'time',
    visible: (s) => s.has('weighingTime'),
    value: (r) => formatReportTimeHm(r.firstWeighedAt),
  },
  {
    key: 'secondWeighedAt',
    label: t('report.out'),
    group: 'time',
    visible: (s) => s.has('weighingTime'),
    value: (r) => formatReportTimeHm(r.secondWeighedAt),
  },
  {
    key: 'doNumber',
    label: t('report.do_no'),
    visible: (s) => s.has('doNumber'),
    value: (r) => r.doNumber,
  },
  {
    key: 'transporterName',
    label: t('report.transporter_name'),
    visible: (s) => s.has('transporterName'),
    value: (r) => r.transporterName ?? '',
  },
  {
    key: 'grossKg',
    label: t('common.gross'),
    group: 'weight',
    align: 'right',
    visible: (s) => s.has('grossTare'),
    value: (r) => formatKg(r.grossKg),
    total: (t) => formatKg(t.grossKg),
  },
  {
    key: 'tareKg',
    label: t('common.tare'),
    group: 'weight',
    align: 'right',
    visible: (s) => s.has('grossTare'),
    value: (r) => formatKg(r.tareKg),
    total: (t) => formatKg(t.tareKg),
  },
  {
    key: 'receivedKg',
    label: t('report.received'),
    group: 'weight',
    align: 'right',
    visible: () => true,
    value: (r) => formatKg(r.receivedKg),
    total: (t) => formatKg(t.receivedKg),
  },
  {
    key: 'deductionKg',
    label: t('report.deduction'),
    group: 'weight',
    align: 'right',
    visible: () => true,
    value: (r) => formatKg(r.deductionKg ?? '0'),
    total: (t) => formatKg(t.deductionKg),
  },
  {
    key: 'netKg',
    label: t('report.net'),
    group: 'weight',
    align: 'right',
    visible: () => true,
    value: (r) => formatKg(r.netKg),
    total: (t) => formatKg(t.netKg),
  },
  {
    key: 'receivedUpToDateKg',
    label: t('report.received_u_today'),
    group: 'weight',
    align: 'right',
    visible: (s) => s.has('receivedUpToDate'),
    value: (r) => formatKg(r.receivedUpToDateKg),
    total: (t) => formatKg(t.receivedUpToDateKg),
  },
  {
    key: 'netUpToDateKg',
    label: t('report.net_u_today'),
    group: 'weight',
    align: 'right',
    visible: (s) => s.has('netUpToDate'),
    value: (r) => formatKg(r.netUpToDateKg),
    total: (t) => formatKg(t.netUpToDateKg),
  },
]

const REPORT_TITLES: Record<ReportDirection, string> = {
  ALL: t('report.receiving_per_supplier_report_la1'),
  INBOUND: t('report.good_receive_per_supplier_report'),
  OUTBOUND: t('report.good_issue_per_supplier_report'),
}

const DIRECTION_LABELS: Record<ReportDirection, string> = {
  ALL: t('common.all'),
  INBOUND: t('report.good_receive'),
  OUTBOUND: t('report.good_issue'),
}

const LOOKUP_TITLE: Record<La1LookupKind, string> = {
  commodity: t('report.choose_commodity_2'),
  relation: t('report.choose_supplier_relation'),
}

function La1LookupModal({
  kind,
  onSelect,
  onClose,
}: {
  kind: La1LookupKind
  onSelect: (code: string) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState('')

  const { data, isLoading } = useMasterList(kind, {
    page: 1,
    limit: 50,
    search: search.trim() || undefined,
  })

  const items = (data?.items ?? []).filter(
    (row): row is typeof row & { code: string; name: string } => 'code' in row && 'name' in row,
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
                    {t('report.code')}
                  </th>
                  <th className="border-b border-stone-200 px-3 py-2 font-semibold">
                    {t('report.name')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {items.map((item) => (
                  <tr
                    key={item.code}
                    className="cursor-pointer hover:bg-brand-50"
                    onClick={() => {
                      onSelect(item.code)
                      onClose()
                    }}
                  >
                    <td className="px-3 py-2 font-medium text-stone-900">{item.code}</td>
                    <td className="px-3 py-2 text-stone-600">{item.name}</td>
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

export default function La1Report() {
  const [direction, setDirection] = useState<ReportDirection>('ALL')
  const [from, setFrom] = useState(today())
  const [to, setTo] = useState(today())
  const [commodityCode, setCommodityCode] = useState('')
  const [relationCode, setRelationCode] = useState('')
  const [selected, setSelected] = useState<La1OptionKey[]>(DEFAULT_SELECTED)
  const [hideTableLine, setHideTableLine] = useState(false)
  const [mode, setMode] = useState<'filter' | 'preview'>('filter')
  const [applied, setApplied] = useState<La1ReportQuery | null>(null)
  const [appliedDirection, setAppliedDirection] = useState<ReportDirection>('ALL')
  const [formError, setFormError] = useState<string | null>(null)
  const [lookupKind, setLookupKind] = useState<La1LookupKind | null>(null)
  const reportRef = useRef<HTMLDivElement>(null)

  const query = useLa1Report(applied)
  const report = query.data
  const selectedSet = new Set(selected)
  const columns = COLUMNS.filter((c) => c.visible(selectedSet))
  const timeSpan = columns.filter((c) => c.group === 'time').length
  const weightSpan = columns.filter((c) => c.group === 'weight').length
  const cellClass = `${hideTableLine ? 'border-b border-stone-200' : 'border border-stone-300'} px-2 py-1 whitespace-nowrap`

  const toggle = (key: La1OptionKey) =>
    setSelected((cur) => (cur.includes(key) ? cur.filter((item) => item !== key) : [...cur, key]))

  const submit = (event: SyntheticEvent) => {
    event.preventDefault()

    if (!from || !to) return setFormError(t('report.enter_the_start_and_end'))

    if (to < from) return setFormError(t('report.the_end_date_must_be'))

    if (!isWithinOneMonthRange(from, to))
      return setFormError(t('report.the_date_range_cannot_exceed'))

    if (!commodityCode.trim()) return setFormError(t('report.enter_the_commodity_code'))

    if (!relationCode.trim()) return setFormError(t('report.enter_the_supplier_code'))

    setFormError(null)
    setAppliedDirection(direction)

    setApplied({
      from,
      to,
      direction,
      commodityCode: commodityCode.trim(),
      relationCode: relationCode.trim(),
    })

    setMode('preview')
  }

  return (
    <div className="space-y-6">
      {mode === 'filter' && (
        <div className="no-print">
          <PageHeader
            title={t('common.receiving_per_supplier_la1')}
            subtitle={t('report.receiving_per_supplier_la1_weighing')}
          />
        </div>
      )}

      {mode === 'filter' ? (
        <form
          onSubmit={submit}
          className="no-print space-y-5 rounded-2xl border border-stone-200 p-5"
        >
          <div className="space-y-1.5 border-b border-stone-200 pb-4">
            <p className="text-xs font-medium text-stone-600">{t('report.report_type')}</p>
            <div className="flex flex-wrap gap-5 text-sm">
              {(
                [
                  ['ALL', t('common.all')],
                  ['INBOUND', t('report.good_receive')],
                  ['OUTBOUND', t('report.good_issue')],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="direction"
                    checked={direction === value}
                    onChange={() => setDirection(value)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Field label={t('report.from')} required>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label={t('report.to_2')} required hint={t('report.up_to_1_month')}>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Field label={t('report.commodity')} required>
              <div className="flex gap-1.5">
                <Input
                  placeholder="8010-10.11102"
                  value={commodityCode}
                  onChange={(e) => setCommodityCode(e.target.value)}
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
            <Field label={t('report.supplier')} required>
              <div className="flex gap-1.5">
                <Input
                  placeholder={t('report.supplier_relation_code')}
                  value={relationCode}
                  onChange={(e) => setRelationCode(e.target.value)}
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
          </div>

          <div className="grid grid-flow-col grid-rows-3 gap-x-6 gap-y-2 rounded-xl border border-stone-200 bg-stone-50/50 p-4">
            {LA1_OPTIONS.map((option) => (
              <label key={option.key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selectedSet.has(option.key)}
                  onChange={() => toggle(option.key)}
                />
                {option.label}
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={hideTableLine}
                onChange={(e) => setHideTableLine(e.target.checked)}
              />
              {t('report.hide_table_line')}
            </label>
            <Button type="submit" isLoading={query.isFetching}>
              {t('report.process')}
            </Button>
          </div>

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
                {formatReportDate(applied?.from)} s/d {formatReportDate(applied?.to)}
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
                disabled={!report?.rows.length}
                onClick={() => {
                  if (!report) return

                  const lines = [
                    [
                      t('report.no_2'),
                      ...columns.map((c) =>
                        c.group === 'time'
                          ? t('report.time_with_label', { label: c.label })
                          : c.label,
                      ),
                    ],
                    ...report.rows.map((row, idx) => [
                      String(idx + 1),
                      ...columns.map((c) => c.value(row)),
                    ]),
                    ['TOTAL', ...columns.map((c) => c.total?.(report.totals) ?? '')],
                  ]

                  downloadCsv(`la1-${report.from}-${report.to}.csv`, toCsv(lines))
                }}
              >
                {t('report.export_csv')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<Download />}
                disabled={!report?.rows.length}
                onClick={() =>
                  report &&
                  downloadReportHtml(
                    `la1-${report.from}-${report.to}.html`,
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

          {query.isPending && <LoadingState message={t('report.loading_the_la1_report')} />}

          {query.isError && (
            <ErrorState
              message={getErrorMessage(query.error, t('report.unable_to_load_the_la1'))}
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
              <div className="max-w-md space-y-0.5 pt-1 text-xs text-stone-700">
                <p className="grid grid-cols-[96px_1fr] border-b border-stone-200 pb-0.5">
                  <span>{t('report.commodity')}</span>
                  <strong>
                    : {report.commodityCode}
                    {report.commodityName ? ` - ${report.commodityName}` : ''}
                  </strong>
                </p>
                <p className="grid grid-cols-[96px_1fr] border-b border-stone-200 pb-0.5">
                  <span>{t('common.relation_2')}</span>
                  <strong>: {report.relationName || report.relationCode}</strong>
                </p>
                <p className="grid grid-cols-[96px_1fr] border-b border-stone-200 pb-0.5">
                  <span>{t('report.selected_date_2')}</span>
                  <strong>
                    {t('report.to_3', {
                      from: formatReportDate(report.from),
                      to: formatReportDate(report.to),
                    })}
                  </strong>
                </p>
                <p className="grid grid-cols-[96px_1fr]">
                  <span>{t('common.report_date')}</span>
                  <strong>: {formatReportDate(report.plant.generatedAt)}</strong>
                </p>
              </div>

              <div className="print-unbounded overflow-x-auto pt-2">
                <table className="min-w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-stone-100">
                    <tr>
                      <th rowSpan={2} className={cellClass}>
                        {t('report.no')}
                      </th>
                      {(() => {
                        let renderedTime = false
                        let renderedWeight = false

                        return columns.map((c) => {
                          if (c.group === 'time') {
                            if (renderedTime) return null

                            renderedTime = true

                            return (
                              <th key="time-group" colSpan={timeSpan} className={cellClass}>
                                {t('report.time_2')}
                              </th>
                            )
                          }

                          if (c.group === 'weight') {
                            if (renderedWeight) return null

                            renderedWeight = true

                            return (
                              <th key="weight-group" colSpan={weightSpan} className={cellClass}>
                                {t('report.weight')}
                              </th>
                            )
                          }

                          return (
                            <th key={c.key} rowSpan={2} className={cellClass}>
                              {c.label}
                            </th>
                          )
                        })
                      })()}
                    </tr>
                    <tr>
                      {columns
                        .filter((c) => c.group === 'time' || c.group === 'weight')
                        .map((c) => (
                          <th key={c.key} className={cellClass}>
                            {c.label}
                          </th>
                        ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.length === 0 && (
                      <tr>
                        <td className={`${cellClass} text-center`} colSpan={columns.length + 1}>
                          {t('report.no_data_in_this_period')}
                        </td>
                      </tr>
                    )}
                    {report.rows.map((row, idx) => (
                      <tr key={`${row.referenceNumber}-${idx}`}>
                        <td className={`${cellClass} text-right`}>{idx + 1}</td>
                        {columns.map((c) => (
                          <td
                            key={c.key}
                            className={`${cellClass} ${c.align === 'right' ? 'text-right' : ''}`}
                          >
                            {c.value(row)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  {report.rows.length > 0 && (
                    <tfoot>
                      <tr className="bg-stone-100 font-bold">
                        <td className={cellClass}>T O T A L</td>
                        {columns.map((c) => (
                          <td
                            key={c.key}
                            className={`${cellClass} ${c.align === 'right' ? 'text-right' : ''}`}
                          >
                            {c.total?.(report.totals) ?? ''}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              <div className="grid grid-cols-3 gap-6 pt-8 text-center text-xs text-stone-700">
                <div>
                  <p className="font-semibold">{t('report.prepared_by')}</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
                  <p className="mt-1 font-medium text-stone-900">{report.plant.generatedBy}</p>
                </div>
                <div>
                  <p className="font-semibold">{t('report.checked_by')}</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
                </div>
                <div>
                  <p className="font-semibold">{t('report.approved_by')}</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {lookupKind && (
        <La1LookupModal
          kind={lookupKind}
          onSelect={(code) => {
            if (lookupKind === 'commodity') setCommodityCode(code)
            else setRelationCode(code)
          }}
          onClose={() => setLookupKind(null)}
        />
      )}
    </div>
  )
}
