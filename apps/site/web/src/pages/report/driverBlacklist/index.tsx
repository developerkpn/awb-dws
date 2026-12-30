import { t } from '@awb/i18n'
import { useRef, useState, type SyntheticEvent } from 'react'
import type {
  DriverBlacklistLocationOption,
  DriverBlacklistReportGroup,
  DriverBlacklistReportQuery,
} from '@awb/contracts'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import { useDriverBlacklistLocations, useDriverBlacklistReport } from '@/hooks/report'
import type { DriverBlacklistFormState, DriverBlacklistLookupKind } from '@/types/report'
import { Button } from '@/ui/Button'
import { PageHeader } from '@/ui/Card'
import { Field, FormError, Input } from '@/ui/Field'
import { Modal } from '@/ui/Modal'
import { ArrowLeft, Download, Print } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import { downloadCsv, downloadReportHtml, formatReportDate, toCsv, today } from '@/utils/report'

const INITIAL: DriverBlacklistFormState = {
  companyCode: '',
  companyName: '',
  locationCode: '',
  locationName: '',
  from: today(),
  to: today(),
}

function buildCsv(groups: DriverBlacklistReportGroup[]) {
  const headers = [
    t('report.company_code'),
    t('report.company_name'),
    t('report.location_code'),
    t('report.location_name'),
    t('report.no'),
    t('common.driver_licence_no'),
    t('common.driver_name'),
    t('report.address'),
    t('report.place_of_birth'),
    t('report.date_of_birth'),
    t('report.blacklist_reason'),
    t('common.truck_number'),
  ]

  const rows: string[][] = []

  for (const group of groups) {
    group.rows.forEach((row, index) => {
      rows.push([
        group.companyCode,
        group.companyName,
        group.locationCode,
        group.locationName,
        String(index + 1),
        row.licenseNumber,
        row.name,
        row.address ?? '',
        row.birthPlace ?? '',
        formatReportDate(row.birthDate),
        row.blacklistReason ?? '',
        row.truckNumber ?? '',
      ])
    })
  }

  return toCsv([headers, ...rows])
}

function LocationLookupModal({
  kind,
  options,
  isLoading,
  onSelect,
  onClose,
}: {
  kind: DriverBlacklistLookupKind
  options: DriverBlacklistLocationOption[]
  isLoading: boolean
  onSelect: (option: DriverBlacklistLocationOption) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const needle = search.trim().toLowerCase()

  const filtered = options.filter((opt) => {
    if (!needle) return true

    return (
      opt.companyCode.toLowerCase().includes(needle) ||
      opt.companyName.toLowerCase().includes(needle) ||
      opt.locationCode.toLowerCase().includes(needle) ||
      opt.locationName.toLowerCase().includes(needle)
    )
  })

  const uniqueCompanies = Array.from(
    new Map(options.map((opt) => [opt.companyCode, opt])).values(),
  ).filter((opt) => {
    if (!needle) return true

    return (
      opt.companyCode.toLowerCase().includes(needle) ||
      opt.companyName.toLowerCase().includes(needle)
    )
  })

  const items = kind === 'company' ? uniqueCompanies : filtered

  return (
    <Modal
      onClose={onClose}
      title={kind === 'company' ? t('report.choose_company') : t('report.choose_location')}
      size="lg"
    >
      <div className="space-y-3">
        <Input
          placeholder={t('report.search_code_or_name')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          autoFocus
        />

        {isLoading ? (
          <LoadingState />
        ) : !items.length ? (
          <div className="rounded-lg border border-dashed border-stone-200 py-6 text-center text-sm text-stone-500">
            {t('report.no_data_found')}
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto rounded-lg border border-stone-200">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-left text-stone-600">
                  <th className="px-3 py-2 font-semibold">{t('common.company')}</th>
                  {kind === 'location' ? (
                    <th className="px-3 py-2 font-semibold">{t('report.location')}</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {items.map((opt) => (
                  <tr
                    key={`${opt.companyCode}-${opt.locationCode}`}
                    onClick={() => onSelect(opt)}
                    className="cursor-pointer hover:bg-brand-50"
                  >
                    <td className="px-3 py-2">
                      <span className="font-semibold text-stone-900">{opt.companyCode}</span>
                      <span className="ml-2 text-stone-600">{opt.companyName}</span>
                    </td>
                    {kind === 'location' ? (
                      <td className="px-3 py-2">
                        <span className="font-semibold text-stone-900">{opt.locationCode}</span>
                        <span className="ml-2 text-stone-600">{opt.locationName}</span>
                      </td>
                    ) : null}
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

export default function DriverBlacklistReport() {
  const [form, setForm] = useState<DriverBlacklistFormState>(INITIAL)
  const [submitted, setSubmitted] = useState<DriverBlacklistReportQuery | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [lookupKind, setLookupKind] = useState<DriverBlacklistLookupKind | null>(null)
  const reportRef = useRef<HTMLDivElement>(null)

  const locationsQuery = useDriverBlacklistLocations()
  const { data, isFetching, error, refetch } = useDriverBlacklistReport(submitted)

  const locations = locationsQuery.data ?? []

  const applyLookup = (option: DriverBlacklistLocationOption) => {
    if (lookupKind === 'company') {
      setForm((f) => ({
        ...f,
        companyCode: option.companyCode,
        companyName: option.companyName,
      }))
    } else if (lookupKind === 'location') {
      setForm((f) => ({
        ...f,
        companyCode: option.companyCode,
        companyName: option.companyName,
        locationCode: option.locationCode,
        locationName: option.locationName,
      }))
    }

    setLookupKind(null)
  }

  const submit = (event: SyntheticEvent) => {
    event.preventDefault()

    const hasFrom = Boolean(form.from)
    const hasTo = Boolean(form.to)

    if (hasFrom !== hasTo) {
      setFormError(t('report.enter_both_from_date'))

      return
    }

    if (hasFrom && hasTo && form.to < form.from) {
      setFormError(t('report.to_date_must_be'))

      return
    }

    const useDateFilter = hasFrom && hasTo

    setFormError(null)

    setSubmitted({
      companyCode: form.companyCode.trim() || undefined,
      locationCode: form.locationCode.trim() || undefined,
      useDateFilter,
      from: useDateFilter ? form.from : undefined,
      to: useDateFilter ? form.to : undefined,
    })
  }

  if (!submitted) {
    const defaultPlant = locations[0]

    return (
      <div className="space-y-6">
        <PageHeader
          title={t('common.driver_blacklist_report')}
          subtitle={t('report.drivers_blacklisted_at_this_plant')}
        />

        <form
          onSubmit={submit}
          className="space-y-6 rounded-2xl border border-stone-200 bg-white p-6"
        >
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('common.company')}>
              <div className="flex items-center gap-2">
                <Input
                  value={form.companyCode}
                  placeholder={
                    defaultPlant
                      ? `${defaultPlant.companyCode} — ${defaultPlant.companyName}`
                      : t('report.company_code_default_plant')
                  }
                  onChange={(e) => {
                    const code = e.target.value

                    const match = locations.find(
                      (loc) => loc.companyCode.toUpperCase() === code.trim().toUpperCase(),
                    )

                    setForm((f) => ({
                      ...f,
                      companyCode: code,
                      companyName: match?.companyName ?? '',
                    }))
                  }}
                />
                <Button type="button" variant="secondary" onClick={() => setLookupKind('company')}>
                  ..
                </Button>
              </div>
              {form.companyName ? (
                <p className="mt-1 text-xs text-stone-500">{form.companyName}</p>
              ) : null}
            </Field>

            <Field label={t('report.location')}>
              <div className="flex items-center gap-2">
                <Input
                  value={form.locationCode}
                  placeholder={
                    defaultPlant
                      ? `${defaultPlant.locationCode} — ${defaultPlant.locationName}`
                      : t('report.location_code_default_plant')
                  }
                  onChange={(e) => {
                    const code = e.target.value

                    const match = locations.find(
                      (loc) => loc.locationCode.toUpperCase() === code.trim().toUpperCase(),
                    )

                    setForm((f) => ({
                      ...f,
                      locationCode: code,
                      locationName: match?.locationName ?? '',
                    }))
                  }}
                />
                <Button type="button" variant="secondary" onClick={() => setLookupKind('location')}>
                  ..
                </Button>
              </div>
              {form.locationName ? (
                <p className="mt-1 text-xs text-stone-500">{form.locationName}</p>
              ) : null}
            </Field>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('report.from_date')}>
              <Input
                type="date"
                value={form.from}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    from: e.target.value,
                  }))
                }
              />
            </Field>

            <Field label={t('report.to_date')}>
              <Input
                type="date"
                value={form.to}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    to: e.target.value,
                  }))
                }
              />
            </Field>
          </div>

          {formError ? <FormError message={formError} /> : null}

          <div className="flex justify-end gap-2 border-t border-stone-200 pt-4">
            <Button type="button" variant="secondary" onClick={() => setForm(INITIAL)}>
              {t('common.reset')}
            </Button>
            <Button type="submit">{t('report.process')}</Button>
          </div>
        </form>

        {lookupKind ? (
          <LocationLookupModal
            kind={lookupKind}
            options={locations}
            isLoading={locationsQuery.isLoading}
            onSelect={applyLookup}
            onClose={() => setLookupKind(null)}
          />
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            icon={<ArrowLeft />}
            onClick={() => setSubmitted(null)}
          >
            {t('report.change_filter')}
          </Button>
          {data ? (
            <p className="text-xs text-stone-600">
              <strong className="text-stone-900">
                {t('report.records', { rowCount: data.rowCount })}
              </strong>
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<Download />}
            disabled={!data?.rowCount}
            onClick={() =>
              data && downloadCsv(`driver-blacklist-${today()}.csv`, buildCsv(data.groups))
            }
          >
            {t('report.export_csv')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<Download />}
            disabled={!data?.rowCount}
            onClick={() =>
              data &&
              downloadReportHtml(
                `driver-blacklist-${today()}.html`,
                t('report.driver_blacklist_report'),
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
            disabled={!data}
            onClick={() => window.print()}
          >
            {t('common.print')}
          </Button>
        </div>
      </div>

      {isFetching ? <LoadingState /> : null}

      {error ? (
        <ErrorState message={getErrorMessage(error)} onRetry={() => void refetch()} />
      ) : null}

      {data
        ? (() => {
            const rows = data.groups.flatMap((g) => g.rows)

            const companyLabel = data.companyName
              ? `${data.companyName} (${data.companyCode})`
              : (data.companyCode ?? data.plant.companyCode)

            const locationLabel = data.locationName
              ? `${data.locationName} (${data.locationCode})`
              : (data.locationCode ?? data.plant.locationCode)

            return (
              <div
                ref={reportRef}
                className="print-area space-y-6 rounded-2xl border border-stone-200 bg-white p-6 print:border-0 print:p-0"
              >
                <div className="space-y-1">
                  <h2 className="text-lg font-bold tracking-wide text-stone-900">
                    {t('report.report_of_blacklist_driver')}
                  </h2>

                  <div className="text-sm font-medium text-stone-800">
                    {companyLabel} — {locationLabel}
                  </div>

                  <div className="max-w-md space-y-0.5 pt-2 text-xs text-stone-700">
                    <div className="grid grid-cols-[140px_1fr] border-b border-stone-200 pb-0.5">
                      <span>{t('common.report_date')}</span>
                      <strong className="text-stone-900">
                        : {formatReportDate(data.plant.generatedAt)}
                      </strong>
                    </div>
                    <div className="grid grid-cols-[140px_1fr]">
                      <span>{t('report.blacklist_date_between')}</span>
                      <strong className="text-stone-900">
                        :{' '}
                        {data.useDateFilter && data.from && data.to
                          ? t('report.and', {
                              from: formatReportDate(data.from),
                              to: formatReportDate(data.to),
                            })
                          : t('report.all_dates')}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse border border-stone-300 text-xs">
                    <thead className="bg-stone-100 text-stone-700">
                      <tr>
                        <th className="border border-stone-300 px-2.5 py-1.5 text-center font-semibold">
                          {t('report.no')}
                        </th>
                        <th className="border border-stone-300 px-2.5 py-1.5 text-left font-semibold">
                          {t('common.driver_licence_no')}
                        </th>
                        <th className="border border-stone-300 px-2.5 py-1.5 text-left font-semibold">
                          {t('common.driver_name')}
                        </th>
                        <th className="border border-stone-300 px-2.5 py-1.5 text-left font-semibold">
                          {t('report.address')}
                        </th>
                        <th className="border border-stone-300 px-2.5 py-1.5 text-left font-semibold">
                          {t('report.place_of_birth')}
                        </th>
                        <th className="border border-stone-300 px-2.5 py-1.5 text-left font-semibold">
                          {t('report.date_of_birth')}
                        </th>
                        <th className="border border-stone-300 px-2.5 py-1.5 text-left font-semibold">
                          {t('report.blacklist_reason')}
                        </th>
                        <th className="border border-stone-300 px-2.5 py-1.5 text-left font-semibold">
                          {t('common.truck_number')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {!rows.length ? (
                        <tr>
                          <td
                            colSpan={8}
                            className="border border-stone-300 px-2.5 py-6 text-center text-stone-500"
                          >
                            {t('report.no_data_in_this_period')}
                          </td>
                        </tr>
                      ) : (
                        rows.map((row, idx) => (
                          <tr key={`${row.licenseNumber}-${idx}`} className="hover:bg-stone-50">
                            <td className="border border-stone-300 px-2.5 py-1 text-center tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="border border-stone-300 px-2.5 py-1 font-medium whitespace-nowrap text-stone-900">
                              {row.licenseNumber}
                            </td>
                            <td className="border border-stone-300 px-2.5 py-1 whitespace-nowrap">
                              {row.name}
                            </td>
                            <td className="border border-stone-300 px-2.5 py-1">
                              {row.address ?? ''}
                            </td>
                            <td className="border border-stone-300 px-2.5 py-1 whitespace-nowrap">
                              {row.birthPlace ?? ''}
                            </td>
                            <td className="border border-stone-300 px-2.5 py-1 whitespace-nowrap tabular-nums">
                              {formatReportDate(row.birthDate)}
                            </td>
                            <td className="border border-stone-300 px-2.5 py-1">
                              {row.blacklistReason ?? ''}
                            </td>
                            <td className="border border-stone-300 px-2.5 py-1 whitespace-nowrap">
                              {row.truckNumber ?? ''}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-3 gap-8 pt-6 text-center text-xs text-stone-700">
                  <div>
                    <div className="font-semibold">{t('report.prepared_by')}</div>
                    <div className="mx-auto mt-14 w-40 border-b border-stone-400" />
                    <div className="mt-1 font-semibold text-stone-900">
                      {data.plant.generatedBy}
                    </div>
                  </div>
                  <div>
                    <div className="font-semibold">{t('report.checked_by')}</div>
                    <div className="mx-auto mt-14 w-40 border-b border-stone-400" />
                  </div>
                  <div>
                    <div className="font-semibold">{t('report.approved_by')}</div>
                    <div className="mx-auto mt-14 w-40 border-b border-stone-400" />
                  </div>
                </div>
              </div>
            )
          })()
        : null}
    </div>
  )
}
