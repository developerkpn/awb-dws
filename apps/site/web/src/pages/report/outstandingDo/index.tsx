import { useRef, useState, type SyntheticEvent } from 'react'
import { useNavigate } from 'react-router'
import type { OutstandingDoReportQuery, OutstandingDoReportType } from '@awb/contracts'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import { useOutstandingDoLookup, useOutstandingDoReport } from '@/hooks/report'
import type {
  OutstandingDoColumn,
  OutstandingDoFormState,
  OutstandingDoOptionKey,
} from '@/types/report'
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

const INITIAL: OutstandingDoFormState = {
  reportType: 'GOOD_ISSUE',
  showClosedDo: false,
  doNumberFrom: '',
  doNumberTo: '',
  currentDate: today(),
  maxRow: '999',
}

const DISPLAY_OPTIONS: Array<{ key: OutstandingDoOptionKey; label: string }> = [
  {
    key: 'returnKg',
    label: 'Return in KG',
  },
  {
    key: 'returnPack',
    label: 'Return in Pack',
  },
  {
    key: 'lossKg',
    label: 'Loss in KG',
  },
  {
    key: 'contractNumber',
    label: 'Contract No',
  },
  {
    key: 'poSoNumber',
    label: 'PO/SO No',
  },
  {
    key: 'incoterm',
    label: 'Incoterm',
  },
  {
    key: 'totalMtd',
    label: 'Total MTD',
  },
]

function buildColumns(reportType: OutstandingDoReportType): OutstandingDoColumn[] {
  return [
    {
      key: 'doDate',
      label: 'DO/SO Date',
      visible: () => true,
      value: (r) => formatReportDate(r.doDate),
    },
    {
      key: 'doNumber',
      label: 'DO/SO Number',
      visible: () => true,
      value: (r) => r.doNumber,
    },
    {
      key: 'contractNumber',
      label: 'Contract No',
      visible: (s) => s.has('contractNumber'),
      value: (r) => r.contractNumber ?? '',
    },
    {
      key: 'poSoNumber',
      label: 'PO/SO No',
      visible: (s) => s.has('poSoNumber'),
      value: (r) => r.poSoNumber ?? '',
    },
    {
      key: 'incoterm',
      label: 'Incoterm',
      visible: (s) => s.has('incoterm'),
      value: (r) => r.incoterm ?? '',
    },
    {
      key: 'relation',
      label: 'Relation',
      visible: () => true,
      value: (r) => r.relationCode ?? '',
    },
    {
      key: 'commodity',
      label: 'Commodity',
      visible: () => true,
      value: (r) => r.commodityCode ?? '',
    },
    {
      key: 'baseUom',
      label: 'UOM',
      visible: (s) => s.has('showQtyInBaseUom'),
      value: () => 'KG',
    },
    {
      key: 'partyKg',
      label: 'Party',
      align: 'right',
      visible: () => true,
      value: (r) => formatKg(r.partyKg),
    },
    {
      key: 'netQtyKg',
      label: reportType === 'GOOD_RECEIVE' ? 'Net Good Receive' : 'Net Good Issue',
      align: 'right',
      visible: () => true,
      value: (r) => formatKg(r.netQtyKg),
      total: (t) => formatKg(t.netQtyKg),
    },
    {
      key: 'returnKg',
      label: 'Return (KG)',
      align: 'right',
      visible: (s) => s.has('returnKg'),
      value: (r) => formatKg(r.returnKg),
      total: (t) => formatKg(t.returnKg),
    },
    {
      key: 'returnPack',
      label: 'Return (Pack)',
      align: 'right',
      visible: (s) => s.has('returnPack'),
      value: (r) => formatKg(r.returnPack),
      total: (t) => formatKg(t.returnPack),
    },
    {
      key: 'lossKg',
      label: 'Loss (KG)',
      align: 'right',
      visible: (s) => s.has('lossKg'),
      value: (r) => formatKg(r.lossKg),
      total: (t) => formatKg(t.lossKg),
    },
    {
      key: 'totalMtdKg',
      label: 'Total MTD',
      align: 'right',
      visible: (s) => s.has('totalMtd'),
      value: (r) => formatKg(r.totalMtdKg),
      total: (t) => formatKg(t.totalMtdKg),
    },
    {
      key: 'outstandingKg',
      label: 'Outstanding',
      align: 'right',
      visible: () => true,
      value: (r) => formatKg(r.outstandingKg),
      total: (t) => formatKg(t.outstandingKg),
    },
  ]
}

const CELL = 'border border-stone-300 px-2.5 py-1.5 whitespace-nowrap'

function DoLookupModal({
  target,
  reportType,
  showClosedDo,
  onSelect,
  onClose,
}: {
  target: 'from' | 'to'
  reportType: OutstandingDoReportType
  showClosedDo: boolean
  onSelect: (doNumber: string) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState('')

  const contracts = useOutstandingDoLookup(
    {
      reportType,
      showClosedDo,
      search,
      limit: 50,
    },
    true,
  )

  return (
    <Modal
      title={target === 'from' ? 'Pilih DO Number From' : 'Pilih DO Number To'}
      onClose={onClose}
      size="lg"
    >
      <div className="space-y-4">
        <Input
          placeholder="Cari nomor DO, kontrak, atau relasi..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          autoFocus
        />
        {contracts.isLoading ? (
          <LoadingState message="Memuat daftar DO..." />
        ) : contracts.isError ? (
          <ErrorState
            message={getErrorMessage(contracts.error, 'Gagal memuat daftar DO.')}
            onRetry={() => void contracts.refetch()}
          />
        ) : (
          <div className="max-h-80 overflow-y-auto rounded-lg border border-stone-200">
            <table className="min-w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-stone-100 text-left text-stone-700">
                <tr>
                  <th className="border-b border-stone-200 px-3 py-2">DO Number</th>
                  <th className="border-b border-stone-200 px-3 py-2">DO Date</th>
                  <th className="border-b border-stone-200 px-3 py-2">Contract</th>
                  <th className="border-b border-stone-200 px-3 py-2">Relation</th>
                  <th className="border-b border-stone-200 px-3 py-2">Commodity</th>
                </tr>
              </thead>
              <tbody>
                {contracts.data?.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-stone-500">
                      Tidak ada DO ditemukan.
                    </td>
                  </tr>
                )}
                {contracts.data?.map((item) => (
                  <tr
                    key={item.doNumber}
                    onClick={() => {
                      onSelect(item.doNumber)
                      onClose()
                    }}
                    className="cursor-pointer border-b border-stone-100 hover:bg-brand-50"
                  >
                    <td className="px-3 py-2 font-medium text-stone-900">
                      <span>{item.doNumber}</span>
                      {item.isClosed && (
                        <span className="ml-1.5 rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-medium text-stone-600">
                          Closed
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-stone-600">{formatReportDate(item.doDate)}</td>
                    <td className="px-3 py-2 text-stone-600">{item.contractNumber ?? '-'}</td>
                    <td className="px-3 py-2 text-stone-600">
                      {item.relationName ?? item.relationCode ?? '-'}
                    </td>
                    <td className="px-3 py-2 text-stone-600">{item.commodityCode ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  )
}

export default function OutstandingDoReport() {
  const navigate = useNavigate()
  const [form, setForm] = useState<OutstandingDoFormState>(INITIAL)
  const [selected, setSelected] = useState<OutstandingDoOptionKey[]>([])
  const [applied, setApplied] = useState<OutstandingDoReportQuery | null>(null)
  const [mode, setMode] = useState<'filter' | 'preview'>('filter')
  const [formError, setFormError] = useState<string | null>(null)
  const [lookupTarget, setLookupTarget] = useState<'from' | 'to' | null>(null)
  const reportRef = useRef<HTMLDivElement>(null)

  const query = useOutstandingDoReport(applied)
  const report = query.data
  const selectedSet = new Set(selected)

  const columns = buildColumns(applied?.reportType ?? form.reportType).filter((c) =>
    c.visible(selectedSet),
  )

  const set = <K extends keyof OutstandingDoFormState>(
    key: K,
    value: OutstandingDoFormState[K],
  ) => {
    setFormError(null)

    setForm((current) => ({
      ...current,
      [key]: value,
    }))
  }

  const toggleOption = (key: OutstandingDoOptionKey) =>
    setSelected((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    )

  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault()

    if (!form.doNumberFrom.trim()) {
      setFormError('Please Fill in First DO Number.')

      return
    }

    if (!form.doNumberTo.trim()) {
      setFormError('Please Fill in Second DO Number.')

      return
    }

    if (!form.currentDate) {
      setFormError('Enter Current Date.')

      return
    }

    const maxRow = Number(form.maxRow) || 999

    setFormError(null)

    setApplied({
      reportType: form.reportType,
      showClosedDo: form.showClosedDo,
      doNumberFrom: form.doNumberFrom.trim(),
      doNumberTo: form.doNumberTo.trim(),
      currentDate: form.currentDate,
      maxRow: Math.min(Math.max(1, maxRow), 5000),
    })

    setMode('preview')
  }

  return (
    <div className="space-y-6">
      {mode === 'filter' ? (
        <>
          <div className="no-print">
            <PageHeader
              title="Laporan Sisa Kuantiti WB DO"
              subtitle="Report Outstanding DO/Contract (Good Receive / Good Issue)."
            />
          </div>

          <form
            onSubmit={onSubmit}
            className="space-y-5 rounded-2xl border border-stone-200 bg-white p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-stone-200 bg-stone-50/60 p-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-stone-600">Report Type</p>
                <div className="flex flex-wrap gap-5 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="reportType"
                      checked={form.reportType === 'GOOD_RECEIVE'}
                      onChange={() => set('reportType', 'GOOD_RECEIVE')}
                    />
                    Good Receive
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="reportType"
                      checked={form.reportType === 'GOOD_ISSUE'}
                      onChange={() => set('reportType', 'GOOD_ISSUE')}
                    />
                    Good Issue
                  </label>
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-stone-700">
                <input
                  type="checkbox"
                  checked={form.showClosedDo}
                  onChange={(e) => set('showClosedDo', e.target.checked)}
                />
                Show Closed DO
              </label>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <Field label="DO Number From">
                <div className="flex gap-2">
                  <Input
                    value={form.doNumberFrom}
                    onChange={(e) => set('doNumberFrom', e.target.value)}
                    placeholder="First DO Number"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupTarget('from')}
                    title="Pilih DO Number From"
                  >
                    ..
                  </Button>
                </div>
              </Field>

              <Field label="To">
                <div className="flex gap-2">
                  <Input
                    value={form.doNumberTo}
                    onChange={(e) => set('doNumberTo', e.target.value)}
                    placeholder="Second DO Number"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupTarget('to')}
                    title="Pilih DO Number To"
                  >
                    ..
                  </Button>
                </div>
              </Field>

              <Field label="Current Date">
                <Input
                  type="date"
                  value={form.currentDate}
                  onChange={(e) => set('currentDate', e.target.value)}
                />
              </Field>

              <Field label="Max Row">
                <Input
                  type="number"
                  min={1}
                  max={5000}
                  value={form.maxRow}
                  onChange={(e) => set('maxRow', e.target.value)}
                />
              </Field>
            </div>

            <div className="space-y-3 rounded-xl border border-stone-200 p-4">
              <p className="text-xs font-medium text-stone-600">Display Options</p>
              <div className="grid grid-flow-col grid-rows-2 gap-x-6 gap-y-2 overflow-x-auto pb-1">
                {DISPLAY_OPTIONS.map((option) => (
                  <label
                    key={option.key}
                    className="flex items-center gap-2 whitespace-nowrap text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={selectedSet.has(option.key)}
                      onChange={() => toggleOption(option.key)}
                    />
                    {option.label}
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-2 pt-1 text-sm">
                <input
                  type="checkbox"
                  checked={selectedSet.has('showQtyInBaseUom')}
                  onChange={() => toggleOption('showQtyInBaseUom')}
                />
                Show Qty in base UOM
              </label>
            </div>

            <FormError message={formError} />

            <div className="flex items-center justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => navigate('/reports')}>
                Close
              </Button>
              <Button type="submit" isLoading={query.isFetching}>
                Process
              </Button>
            </div>
          </form>
        </>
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
                <strong className="text-stone-900">
                  {applied?.reportType === 'GOOD_RECEIVE' ? 'Good Receive' : 'Good Issue'}
                </strong>{' '}
                · DO {applied?.doNumberFrom} to {applied?.doNumberTo} ·{' '}
                {formatReportDate(applied?.currentDate)}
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
                    ['No', ...columns.map((c) => c.label)],
                    ...report.rows.map((row, idx) => [
                      String(idx + 1),
                      ...columns.map((c) => c.value(row)),
                    ]),
                    ['TOTAL', ...columns.map((c) => c.total?.(report.totals) ?? '')],
                  ]

                  downloadCsv(
                    `outstanding-do-${report.reportType.toLowerCase()}-${report.currentDate}.csv`,
                    toCsv(lines),
                  )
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
                    `outstanding-do-${report.reportType.toLowerCase()}-${report.currentDate}.html`,
                    'REPORT OF OUTSTANDING DO',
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

          {query.isPending && <LoadingState message="Memuat laporan sisa kuantiti WB DO..." />}

          {query.isError && (
            <ErrorState
              message={getErrorMessage(query.error, 'Unable to load the Outstanding DO report.')}
              onRetry={() => void query.refetch()}
            />
          )}

          {report && (
            <div
              ref={reportRef}
              className="print-area space-y-2 rounded-2xl border border-stone-200 bg-white p-5"
            >
              <h2 className="text-lg font-bold text-stone-900">REPORT OF OUTSTANDING DO</h2>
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
                  Selected Date : <strong>{formatReportDate(report.currentDate)}</strong>
                </p>
                <p>
                  DO/SO Number :{' '}
                  <strong>
                    {report.doNumberFrom} to {report.doNumberTo}
                  </strong>
                </p>
                <p>
                  Report Date : <strong>{formatReportDate(report.plant.generatedAt)}</strong>
                </p>
              </div>

              <div className="print-unbounded overflow-x-auto pt-2">
                <table className="min-w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-stone-100">
                    <tr>
                      <th className={CELL}>No.</th>
                      {columns.map((c) => (
                        <th key={c.key} className={CELL}>
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.length === 0 && (
                      <tr>
                        <td className={`${CELL} text-center`} colSpan={columns.length + 1}>
                          No data in this DO range.
                        </td>
                      </tr>
                    )}
                    {report.rows.map((row, idx) => (
                      <tr key={row.doNumber}>
                        <td className={`${CELL} text-right`}>{idx + 1}</td>
                        {columns.map((c) => (
                          <td
                            key={c.key}
                            className={`${CELL} ${c.align === 'right' ? 'text-right' : ''}`}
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
                        <td className={CELL}>TOTAL</td>
                        {columns.map((c) => (
                          <td
                            key={c.key}
                            className={`${CELL} ${c.align === 'right' ? 'text-right' : ''}`}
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

      {lookupTarget && (
        <DoLookupModal
          target={lookupTarget}
          reportType={form.reportType}
          showClosedDo={form.showClosedDo}
          onSelect={(doNumber) =>
            set(lookupTarget === 'from' ? 'doNumberFrom' : 'doNumberTo', doNumber)
          }
          onClose={() => setLookupTarget(null)}
        />
      )}
    </div>
  )
}
