import { t } from '@awb/i18n'
import { useRef, useState, type SyntheticEvent } from 'react'
import { isWithinOneMonthRange, type QcReportGroup, type QcReportQuery } from '@awb/contracts'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import { useMasterList } from '@/hooks/master'
import { useQcReport } from '@/hooks/report'
import type { QcFormState, QcLookupKind } from '@/types/report'
import { Button } from '@/ui/Button'
import { PageHeader } from '@/ui/Card'
import { Field, FormError, Input } from '@/ui/Field'
import { Modal } from '@/ui/Modal'
import { ArrowLeft, Download, Print } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import { downloadCsv, downloadReportHtml, formatReportDate, toCsv, today } from '@/utils/report'

const INITIAL: QcFormState = {
  direction: 'INBOUND',
  useDateFilter: true,
  from: today(),
  to: today(),
  commodityCode: '',
  estate: '',
  relationCode: '',
  doNumber: '',
  showDoNumber: true,
  outspecOnly: false,
  showMill: false,
}

function buildCsv(groups: QcReportGroup[], options: { showDoNumber: boolean; showMill: boolean }) {
  const qualityCodes: string[] = []
  const seen = new Set<string>()

  for (const group of groups) {
    for (const col of group.qualityColumns) {
      if (!seen.has(col.code)) {
        seen.add(col.code)
        qualityCodes.push(col.code)
      }
    }
  }

  const headers = [
    t('common.commodity_2'),
    t('common.ref_no'),
    ...(options.showDoNumber ? [t('common.do_no')] : []),
    t('common.truck_number'),
    ...(options.showMill ? [t('report.mill_estate')] : []),
    ...qualityCodes.flatMap((code) => [
      t('report.estate_with_code', { code }),
      t('report.factory_with_code', { code }),
    ]),
  ]

  const rows: string[][] = []

  for (const group of groups) {
    for (const row of group.rows) {
      rows.push([
        group.commodityCode,
        row.referenceNumber,
        ...(options.showDoNumber ? [row.doNumber] : []),
        row.plateNumber,
        ...(options.showMill ? [row.estate ?? ''] : []),
        ...qualityCodes.flatMap((code) => {
          const cell = row.qualities[code]

          return [cell?.estateValue ?? '', cell?.factoryValue ?? '']
        }),
      ])
    }
  }

  return toCsv([headers, ...rows])
}

function LookupModal({
  kind,
  onSelect,
  onClose,
}: {
  kind: QcLookupKind
  onSelect: (value: string) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState('')

  const { data, isLoading } = useMasterList(kind, {
    page: 1,
    limit: 50,
    search: search.trim() || undefined,
  })

  const titles: Record<QcLookupKind, string> = {
    commodity: t('report.choose_commodity_2'),
    estate: t('report.choose_estate'),
    relation: t('report.choose_relation'),
    contract: t('report.choose_do_no'),
  }

  return (
    <Modal onClose={onClose} title={titles[kind]} size="lg">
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
          ) : !data?.items.length ? (
            <div className="p-4 text-center text-sm text-stone-500">
              {t('report.no_data_found')}
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-stone-50 text-stone-600">
                <tr>
                  <th className="border-b border-stone-200 px-3 py-2 font-semibold">
                    {t('report.code_do')}
                  </th>
                  <th className="border-b border-stone-200 px-3 py-2 font-semibold">
                    {t('report.name')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {data.items.map((row) => {
                  if ('doNumber' in row) {
                    return (
                      <tr
                        key={row.doNumber}
                        className="cursor-pointer hover:bg-brand-50"
                        onClick={() => {
                          onSelect(row.doNumber)
                          onClose()
                        }}
                      >
                        <td className="px-3 py-2 font-medium text-stone-900">{row.doNumber}</td>
                        <td className="px-3 py-2 text-stone-600">{row.contractNumber ?? '—'}</td>
                      </tr>
                    )
                  }

                  return (
                    <tr
                      key={row.code}
                      className="cursor-pointer hover:bg-brand-50"
                      onClick={() => {
                        onSelect(kind === 'estate' ? row.name : row.code)
                        onClose()
                      }}
                    >
                      <td className="px-3 py-2 font-medium text-stone-900">{row.code}</td>
                      <td className="px-3 py-2 text-stone-600">{row.name}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Modal>
  )
}

export default function QcReport() {
  const [form, setForm] = useState<QcFormState>(INITIAL)
  const [submitted, setSubmitted] = useState<QcReportQuery | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [lookupKind, setLookupKind] = useState<QcLookupKind | null>(null)
  const reportRef = useRef<HTMLDivElement>(null)

  const { data, isFetching, error, refetch } = useQcReport(submitted)

  function onSubmit(event: SyntheticEvent) {
    event.preventDefault()

    if (form.useDateFilter) {
      if (!form.from || !form.to) {
        setFormError(t('report.enter_the_start_and_end_date'))

        return
      }

      if (form.to < form.from) {
        setFormError(t('report.the_end_date_must_be_on_or_after'))

        return
      }

      if (!isWithinOneMonthRange(form.from, form.to)) {
        setFormError(t('report.the_date_range_cannot_exceed_1'))

        return
      }
    }

    setFormError(null)

    setSubmitted({
      direction: form.direction,
      useDateFilter: form.useDateFilter,
      from: form.useDateFilter ? form.from : undefined,
      to: form.useDateFilter ? form.to : undefined,
      commodityCode: form.commodityCode.trim() || undefined,
      estate: form.estate.trim() || undefined,
      relationCode: form.relationCode.trim() || undefined,
      doNumber: form.doNumber.trim() || undefined,
      outspecOnly: form.outspecOnly,
    })
  }

  function applyLookup(value: string) {
    if (lookupKind === 'commodity')
      setForm((f) => ({
        ...f,
        commodityCode: value,
      }))
    else if (lookupKind === 'estate')
      setForm((f) => ({
        ...f,
        estate: value,
      }))
    else if (lookupKind === 'relation')
      setForm((f) => ({
        ...f,
        relationCode: value,
      }))
    else if (lookupKind === 'contract')
      setForm((f) => ({
        ...f,
        doNumber: value,
      }))
  }

  if (!submitted) {
    return (
      <div className="space-y-6">
        <div className="no-print">
          <PageHeader
            title={t('report.quality_control_report')}
            subtitle={t('report.qc_list_estate_and_factory')}
          />
        </div>

        <form
          onSubmit={onSubmit}
          className="no-print space-y-5 rounded-2xl border border-stone-200 p-5"
        >
          <div className="flex flex-wrap gap-8 border-b border-stone-200 pb-4">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-stone-600">{t('report.report_type_2')}</p>
              <div className="flex flex-wrap gap-5 text-sm">
                {(
                  [
                    ['INBOUND', t('report.goods_receive')],
                    ['OUTBOUND', t('report.goods_issue')],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="direction"
                      checked={form.direction === value}
                      onChange={() =>
                        setForm((f) => ({
                          ...f,
                          direction: value,
                        }))
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-stone-600">{t('report.period')}</p>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.useDateFilter}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      useDateFilter: e.target.checked,
                    }))
                  }
                />
                {t('report.on_date')}
              </label>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Field label={t('report.from_date_2')}>
              <Input
                type="date"
                value={form.from}
                disabled={!form.useDateFilter}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    from: e.target.value,
                  }))
                }
              />
            </Field>
            <Field label={t('report.to_date_2')} hint={t('report.up_to_1_month')}>
              <Input
                type="date"
                value={form.to}
                disabled={!form.useDateFilter}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    to: e.target.value,
                  }))
                }
              />
            </Field>
            <Field label={t('common.commodity_2')}>
              <div className="flex gap-1.5">
                <Input
                  value={form.commodityCode}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      commodityCode: e.target.value,
                    }))
                  }
                  placeholder={t('report.all_commodities')}
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setLookupKind('commodity')}
                >
                  ...
                </Button>
              </div>
            </Field>
            <Field label={t('common.estate_2')}>
              <div className="flex gap-1.5">
                <Input
                  value={form.estate}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      estate: e.target.value,
                    }))
                  }
                  placeholder={t('report.all_estates')}
                />
                <Button type="button" variant="secondary" onClick={() => setLookupKind('estate')}>
                  ...
                </Button>
              </div>
            </Field>
            <Field label={t('common.relation')}>
              <div className="flex gap-1.5">
                <Input
                  value={form.relationCode}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      relationCode: e.target.value,
                    }))
                  }
                  placeholder={t('report.all_relations')}
                />
                <Button type="button" variant="secondary" onClick={() => setLookupKind('relation')}>
                  ...
                </Button>
              </div>
            </Field>
            <Field label={t('report.do_no')}>
              <div className="flex gap-1.5">
                <Input
                  value={form.doNumber}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      doNumber: e.target.value,
                    }))
                  }
                  placeholder={t('report.all_dos')}
                />
                <Button type="button" variant="secondary" onClick={() => setLookupKind('contract')}>
                  ...
                </Button>
              </div>
            </Field>
          </div>

          <div className="flex flex-wrap gap-6 border-t border-stone-200 pt-4 text-sm text-stone-800">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={form.showDoNumber}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    showDoNumber: e.target.checked,
                  }))
                }
              />
              {t('report.show_do_no')}
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={form.outspecOnly}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    outspecOnly: e.target.checked,
                  }))
                }
              />
              {t('report.show_outspec_material_only')}
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={form.showMill}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    showMill: e.target.checked,
                  }))
                }
              />
              {t('report.show_mill')}
            </label>
          </div>

          {formError ? <FormError message={formError} /> : null}

          <div className="flex justify-end gap-2 border-t border-stone-200 pt-4">
            <Button type="button" variant="secondary" onClick={() => setForm(INITIAL)}>
              {t('common.reset')}
            </Button>
            <Button type="submit">{t('report.process_2')}</Button>
          </div>
        </form>

        {lookupKind ? (
          <LookupModal
            kind={lookupKind}
            onSelect={applyLookup}
            onClose={() => setLookupKind(null)}
          />
        ) : null}
      </div>
    )
  }

  const reportTitle =
    form.direction === 'INBOUND'
      ? t('report.quality_control_list_of_goods')
      : t('report.quality_control_list_of_goods_issue')

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Button variant="secondary" onClick={() => setSubmitted(null)}>
          <ArrowLeft className="h-4 w-4" />
          {t('report.filter')}
        </Button>

        <div className="flex items-center gap-2">
          {data?.groups.length ? (
            <Button
              variant="secondary"
              onClick={() =>
                downloadCsv(
                  `qc-${data.direction.toLowerCase()}-${today()}.csv`,
                  buildCsv(data.groups, {
                    showDoNumber: form.showDoNumber,
                    showMill: form.showMill,
                  }),
                )
              }
            >
              <Download className="h-4 w-4" />
              {t('report.export_csv')}
            </Button>
          ) : null}
          {data?.groups.length ? (
            <Button
              variant="secondary"
              onClick={() =>
                downloadReportHtml(
                  `qc-${data.direction.toLowerCase()}-${today()}.html`,
                  reportTitle,
                  reportRef.current,
                )
              }
            >
              <Download className="h-4 w-4" />
              {t('report.export_html')}
            </Button>
          ) : null}
          <Button variant="secondary" disabled={!data || isFetching} onClick={() => window.print()}>
            <Print className="h-4 w-4" />
            {t('common.print')}
          </Button>
        </div>
      </div>

      {isFetching ? <LoadingState /> : null}

      {error ? (
        <ErrorState message={getErrorMessage(error)} onRetry={() => void refetch()} />
      ) : null}

      {data ? (
        <div
          ref={reportRef}
          className="print-area space-y-4 rounded-2xl border border-stone-200 bg-white p-5"
        >
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-stone-900">{reportTitle}</h2>
            <div className="text-sm text-stone-800">
              <p>
                {data.plant.companyName} ({data.plant.companyCode})
              </p>
              <p>
                {data.plant.locationName
                  ? `${data.plant.locationName} (${data.plant.locationCode})`
                  : data.plant.locationCode}
              </p>
              {data.plant.address ? (
                <p className="text-xs text-stone-600">{data.plant.address}</p>
              ) : null}
            </div>
            <div className="pt-1 text-xs text-stone-700">
              <p>
                {t('report.selected_date')}{' '}
                <strong>
                  {data.useDateFilter && data.from && data.to
                    ? t('report.to_with_from_and_to', {
                        from: formatReportDate(data.from),
                        to: formatReportDate(data.to),
                      })
                    : t('report.all_dates')}
                </strong>
              </p>
              <p>
                {t('report.report_date')}{' '}
                <strong>{formatReportDate(data.plant.generatedAt)}</strong>
              </p>
            </div>
          </div>

          {data.truncated && (
            <p className="no-print rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {t('report.without_a_date_filter_only')}
            </p>
          )}

          {!data.groups.length ? (
            <div className="overflow-x-auto pt-1">
              <table className="w-full border-collapse text-xs text-stone-800">
                <thead>
                  <tr className="bg-stone-100 text-stone-900">
                    <th className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold">
                      {t('common.commodity_2')}
                    </th>
                    <th className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold">
                      {t('common.ref_no')}
                    </th>
                    {form.showDoNumber ? (
                      <th className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold">
                        {t('common.do_no')}
                      </th>
                    ) : null}
                    <th className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold">
                      {t('common.truck_number')}
                    </th>
                    {form.showMill ? (
                      <th className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold">
                        {t('report.mill_estate')}
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td
                      colSpan={3 + (form.showDoNumber ? 1 : 0) + (form.showMill ? 1 : 0)}
                      className="border border-stone-300 px-3 py-8 text-center text-stone-500"
                    >
                      {t('report.no_data_in_this_period')}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-6 pt-1">
              <p className="text-xs font-medium text-rose-700">{t('report.red_outspec')}</p>
              {data.groups.map((group) => (
                <div key={group.commodityCode} className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs text-stone-800">
                    <thead>
                      <tr className="bg-stone-100 text-stone-900">
                        <th
                          rowSpan={2}
                          className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold"
                        >
                          {t('common.commodity_2')}
                        </th>
                        <th
                          rowSpan={2}
                          className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold"
                        >
                          {t('common.ref_no')}
                        </th>
                        {form.showDoNumber ? (
                          <th
                            rowSpan={2}
                            className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold"
                          >
                            {t('common.do_no')}
                          </th>
                        ) : null}
                        <th
                          rowSpan={2}
                          className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold"
                        >
                          {t('common.truck_number')}
                        </th>
                        {form.showMill ? (
                          <th
                            rowSpan={2}
                            className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold"
                          >
                            {t('report.mill_estate')}
                          </th>
                        ) : null}
                        {group.qualityColumns.map((col) => (
                          <th
                            key={col.code}
                            colSpan={2}
                            title={col.name ?? col.code}
                            className="border border-stone-300 px-2 py-1 text-center font-semibold"
                          >
                            {col.code}
                          </th>
                        ))}
                      </tr>
                      <tr className="bg-stone-100 text-stone-900">
                        {group.qualityColumns.flatMap((col) => [
                          <th
                            key={`${col.code}-estate`}
                            className="border border-stone-300 px-2 py-1 text-center font-semibold"
                          >
                            {t('common.estate_2')}
                          </th>,
                          <th
                            key={`${col.code}-factory`}
                            className="border border-stone-300 px-2 py-1 text-center font-semibold"
                          >
                            {t('report.factory')}
                          </th>,
                        ])}
                      </tr>
                    </thead>
                    <tbody>
                      {group.rows.map((row, idx) => (
                        <tr
                          key={`${row.referenceNumber}-${row.doNumber}-${idx}`}
                          className="hover:bg-stone-50"
                        >
                          {idx === 0 ? (
                            <td
                              rowSpan={group.rows.length}
                              className="border border-stone-300 px-2.5 py-1 align-top font-semibold text-stone-900"
                            >
                              {group.commodityCode}
                            </td>
                          ) : null}
                          <td className="border border-stone-300 px-2.5 py-1 font-medium text-stone-900">
                            {row.referenceNumber}
                          </td>
                          {form.showDoNumber ? (
                            <td className="border border-stone-300 px-2.5 py-1">{row.doNumber}</td>
                          ) : null}
                          <td className="border border-stone-300 px-2.5 py-1 whitespace-nowrap">
                            {row.plateNumber}
                          </td>
                          {form.showMill ? (
                            <td className="border border-stone-300 px-2.5 py-1">
                              {row.estate ?? ''}
                            </td>
                          ) : null}
                          {group.qualityColumns.flatMap((col) => {
                            const cell = row.qualities[col.code]

                            const hasFactory = Boolean(cell?.factoryValue?.trim())
                            const hasEstate = Boolean(cell?.estateValue?.trim())
                            const factoryOutspec = Boolean(cell?.isOutspec && hasFactory)

                            const estateOutspec = Boolean(
                              cell?.isOutspec && !hasFactory && hasEstate,
                            )

                            return [
                              <td
                                key={`${col.code}-e`}
                                className={`border border-stone-300 px-2 py-1 text-right tabular-nums ${
                                  estateOutspec ? 'font-semibold text-rose-700' : ''
                                }`}
                              >
                                {cell?.estateValue ?? ''}
                              </td>,
                              <td
                                key={`${col.code}-f`}
                                className={`border border-stone-300 px-2 py-1 text-right tabular-nums ${
                                  factoryOutspec ? 'font-semibold text-rose-700' : ''
                                }`}
                              >
                                {cell?.factoryValue ?? ''}
                              </td>,
                            ]
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-3 gap-6 pt-8 text-center text-xs text-stone-700">
            <div>
              <p className="font-semibold">{t('report.prepared_by')}</p>
              <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
              <p className="mt-1 font-medium text-stone-900">{data.plant.generatedBy}</p>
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
      ) : null}
    </div>
  )
}
