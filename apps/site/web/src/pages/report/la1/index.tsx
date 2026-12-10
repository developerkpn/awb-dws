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
    label: 'Truck Number',
    defaultChecked: true,
  },
  {
    key: 'transporterName',
    label: 'Transporter Name',
    defaultChecked: true,
  },
  {
    key: 'weighingTime',
    label: 'Weighing Time',
    defaultChecked: true,
  },
  {
    key: 'doNumber',
    label: 'DO No',
    defaultChecked: true,
  },
  {
    key: 'netUpToDate',
    label: 'Net U/ Today',
    defaultChecked: false,
  },
  {
    key: 'receivedUpToDate',
    label: 'Received U/ Today',
    defaultChecked: false,
  },
  {
    key: 'grossTare',
    label: 'Gross / Tare',
    defaultChecked: true,
  },
]

const DEFAULT_SELECTED: La1OptionKey[] = LA1_OPTIONS.filter((o) => o.defaultChecked).map(
  (o) => o.key,
)

const COLUMNS: La1Column[] = [
  {
    key: 'reportDate',
    label: 'Date',
    visible: () => true,
    value: (r) => formatReportDate(r.reportDate),
  },
  {
    key: 'referenceNumber',
    label: 'Reference No.',
    visible: () => true,
    value: (r) => r.referenceNumber,
  },
  {
    key: 'plateNumber',
    label: 'Truck No.',
    visible: (s) => s.has('truckNumber'),
    value: (r) => r.plateNumber,
  },
  {
    key: 'firstWeighedAt',
    label: 'In',
    group: 'time',
    visible: (s) => s.has('weighingTime'),
    value: (r) => formatReportTimeHm(r.firstWeighedAt),
  },
  {
    key: 'secondWeighedAt',
    label: 'Out',
    group: 'time',
    visible: (s) => s.has('weighingTime'),
    value: (r) => formatReportTimeHm(r.secondWeighedAt),
  },
  {
    key: 'doNumber',
    label: 'DO No.',
    visible: (s) => s.has('doNumber'),
    value: (r) => r.doNumber,
  },
  {
    key: 'transporterName',
    label: 'Transporter Name',
    visible: (s) => s.has('transporterName'),
    value: (r) => r.transporterName ?? '',
  },
  {
    key: 'grossKg',
    label: 'Gross',
    group: 'weight',
    align: 'right',
    visible: (s) => s.has('grossTare'),
    value: (r) => formatKg(r.grossKg),
    total: (t) => formatKg(t.grossKg),
  },
  {
    key: 'tareKg',
    label: 'Tare',
    group: 'weight',
    align: 'right',
    visible: (s) => s.has('grossTare'),
    value: (r) => formatKg(r.tareKg),
    total: (t) => formatKg(t.tareKg),
  },
  {
    key: 'receivedKg',
    label: 'Received',
    group: 'weight',
    align: 'right',
    visible: () => true,
    value: (r) => formatKg(r.receivedKg),
    total: (t) => formatKg(t.receivedKg),
  },
  {
    key: 'deductionKg',
    label: 'Deduction',
    group: 'weight',
    align: 'right',
    visible: () => true,
    value: (r) => formatKg(r.deductionKg ?? '0'),
    total: (t) => formatKg(t.deductionKg),
  },
  {
    key: 'netKg',
    label: 'Net',
    group: 'weight',
    align: 'right',
    visible: () => true,
    value: (r) => formatKg(r.netKg),
    total: (t) => formatKg(t.netKg),
  },
  {
    key: 'receivedUpToDateKg',
    label: 'Received U/ Today',
    group: 'weight',
    align: 'right',
    visible: (s) => s.has('receivedUpToDate'),
    value: (r) => formatKg(r.receivedUpToDateKg),
    total: (t) => formatKg(t.receivedUpToDateKg),
  },
  {
    key: 'netUpToDateKg',
    label: 'Net U/ Today',
    group: 'weight',
    align: 'right',
    visible: (s) => s.has('netUpToDate'),
    value: (r) => formatKg(r.netUpToDateKg),
    total: (t) => formatKg(t.netUpToDateKg),
  },
]

const REPORT_TITLES: Record<ReportDirection, string> = {
  ALL: 'RECEIVING PER SUPPLIER REPORT (LA1)',
  INBOUND: 'GOOD RECEIVE PER SUPPLIER REPORT (LA1)',
  OUTBOUND: 'GOOD ISSUE PER SUPPLIER REPORT (LA1)',
}

const DIRECTION_LABELS: Record<ReportDirection, string> = {
  ALL: 'All',
  INBOUND: 'Good Receive',
  OUTBOUND: 'Good Issue',
}

const LOOKUP_TITLE: Record<La1LookupKind, string> = {
  commodity: 'Pilih Komoditi',
  relation: 'Pilih Supplier / Relasi',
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
          placeholder="Cari kode atau nama..."
          autoFocus
        />
        <div className="max-h-72 overflow-y-auto rounded-lg border border-stone-200">
          {isLoading ? (
            <div className="p-4 text-center text-sm text-stone-500">Memuat...</div>
          ) : !items.length ? (
            <div className="p-4 text-center text-sm text-stone-500">Data tidak ditemukan.</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-stone-50 text-stone-600">
                <tr>
                  <th className="border-b border-stone-200 px-3 py-2 font-semibold">Kode</th>
                  <th className="border-b border-stone-200 px-3 py-2 font-semibold">Nama</th>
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

    if (!from || !to) return setFormError('Enter the start and end date.')

    if (to < from) return setFormError('The end date must be on or after the start date.')

    if (!isWithinOneMonthRange(from, to))
      return setFormError('The date range cannot exceed 1 month.')

    if (!commodityCode.trim()) return setFormError('Enter the Commodity code.')

    if (!relationCode.trim()) return setFormError('Enter the Supplier code.')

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
            title="Receiving per supplier (LA1)"
            subtitle="Receiving Per Supplier Report (LA1) — rincian timbangan per truk."
          />
        </div>
      )}

      {mode === 'filter' ? (
        <form
          onSubmit={submit}
          className="no-print space-y-5 rounded-2xl border border-stone-200 p-5"
        >
          <div className="space-y-1.5 border-b border-stone-200 pb-4">
            <p className="text-xs font-medium text-stone-600">Report Type</p>
            <div className="flex flex-wrap gap-5 text-sm">
              {(
                [
                  ['ALL', 'All'],
                  ['INBOUND', 'Good Receive'],
                  ['OUTBOUND', 'Good Issue'],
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
            <Field label="From" required>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="To" required hint="Maksimal 1 bulan">
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Field label="Commodity" required>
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
            <Field label="Supplier" required>
              <div className="flex gap-1.5">
                <Input
                  placeholder="Kode supplier / relasi"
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
              Hide Table Line
            </label>
            <Button type="submit" isLoading={query.isFetching}>
              Process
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
                Ubah Filter
              </Button>
              <p className="text-xs text-stone-600">
                <strong className="text-stone-900">{DIRECTION_LABELS[appliedDirection]}</strong> ·{' '}
                {formatReportDate(applied?.from)} s/d {formatReportDate(applied?.to)}
                {report && (
                  <>
                    {' '}
                    · <strong className="text-stone-900">{report.totals.rowCount} records</strong>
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
                      'No',
                      ...columns.map((c) => (c.group === 'time' ? `Time ${c.label}` : c.label)),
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
                Export CSV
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
                Export HTML
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<Print />}
                disabled={!report}
                onClick={() => window.print()}
              >
                Print
              </Button>
            </div>
          </div>

          {query.isPending && <LoadingState message="Memuat laporan LA1..." />}

          {query.isError && (
            <ErrorState
              message={getErrorMessage(query.error, 'Unable to load the LA1 report.')}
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
                  <span>Commodity</span>
                  <strong>
                    : {report.commodityCode}
                    {report.commodityName ? ` - ${report.commodityName}` : ''}
                  </strong>
                </p>
                <p className="grid grid-cols-[96px_1fr] border-b border-stone-200 pb-0.5">
                  <span>Relation</span>
                  <strong>: {report.relationName || report.relationCode}</strong>
                </p>
                <p className="grid grid-cols-[96px_1fr] border-b border-stone-200 pb-0.5">
                  <span>Selected Date</span>
                  <strong>
                    : {formatReportDate(report.from)} to {formatReportDate(report.to)}
                  </strong>
                </p>
                <p className="grid grid-cols-[96px_1fr]">
                  <span>Report Date</span>
                  <strong>: {formatReportDate(report.plant.generatedAt)}</strong>
                </p>
              </div>

              <div className="print-unbounded overflow-x-auto pt-2">
                <table className="min-w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-stone-100">
                    <tr>
                      <th rowSpan={2} className={cellClass}>
                        No.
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
                                Time
                              </th>
                            )
                          }

                          if (c.group === 'weight') {
                            if (renderedWeight) return null

                            renderedWeight = true

                            return (
                              <th key="weight-group" colSpan={weightSpan} className={cellClass}>
                                Weight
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
                          No data in this period.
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
                  <p className="font-semibold">Dibuat Oleh</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
                  <p className="mt-1 font-medium text-stone-900">{report.plant.generatedBy}</p>
                </div>
                <div>
                  <p className="font-semibold">Dicek Oleh</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
                </div>
                <div>
                  <p className="font-semibold">Disetujui Oleh</p>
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
