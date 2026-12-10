import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { weighingSteps, type WeighingQueueItem, type WeighingStep } from '@awb/contracts'
import ErrorState from '@/components/ErrorState'
import { useDebounce } from '@/hooks/useDebounce'
import { useWeighingQueue } from '@/hooks/weighbridge'
import { PageHeader } from '@/ui/Card'
import { FormSuccess, Input } from '@/ui/Field'
import { Contactless, Search } from '@/ui/icons'
import { formatKg } from '@/utils/weighbridge'
import { getErrorMessage } from '@/utils/errorHandler'

const STEP_LABEL: Record<WeighingStep, string> = {
  FIRST: 'First weight (in)',
  SECOND: 'Second weight (out)',
}

const EMPTY: Record<WeighingStep, string> = {
  FIRST: 'No trucks waiting for the first weight.',
  SECOND: 'No trucks waiting for the second weight.',
}

function parseStep(value: string | null): WeighingStep {
  return weighingSteps.find((step) => step === value) ?? 'FIRST'
}

function QueueRow({ row, onOpen }: { row: WeighingQueueItem; onOpen: () => void }) {
  return (
    <tr
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onOpen()
      }}
      className="cursor-pointer border-t border-stone-100 hover:bg-stone-50 focus:bg-stone-50 focus:outline-none"
    >
      <td className="px-4 py-3">
        <p className="font-semibold text-stone-900">{row.plateNumber}</p>
        <p className="mt-0.5 font-mono text-xs text-stone-500">{row.registrationNumber}</p>
        {row.cardNumber && (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-stone-600">
            <Contactless aria-label="RFID card" className="size-3.5 text-stone-400" />
            <span className="font-mono">{row.cardNumber}</span>
          </p>
        )}
      </td>
      <td className="px-4 py-3">
        <p className="text-stone-900">{row.driverName || '—'}</p>
        <p className="mt-0.5 text-xs text-stone-500">{row.transporterName || 'No transporter'}</p>
      </td>
      <td className="px-4 py-3">
        {row.dos.map((line) => (
          <p key={line.doNumber} className="text-stone-900">
            <span className="mr-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-xs font-medium text-stone-700">
              {line.transactionCode}
            </span>
            <span className="font-mono text-xs">{line.doNumber}</span>
            {line.commodityName && (
              <span className="ml-1.5 text-xs text-stone-500">{line.commodityName}</span>
            )}
          </p>
        ))}
      </td>
      <td className="px-4 py-3 text-right">
        {row.firstWeightKg ? (
          <>
            <p className="font-semibold text-stone-900 tabular-nums">
              {formatKg(row.firstWeightKg)} kg
            </p>
            <p className="mt-0.5 font-mono text-xs text-stone-500">{row.weighingNumber}</p>
          </>
        ) : (
          <span className="text-stone-400">—</span>
        )}
      </td>
      <td className="px-4 py-3 text-right text-xs text-stone-500">
        {new Date(row.registeredAt).toLocaleString('id-ID', {
          dateStyle: 'short',
          timeStyle: 'short',
        })}
      </td>
    </tr>
  )
}

export default function ListWeighbridge() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const [searchText, setSearchText] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const search = useDebounce(searchText.trim(), 300)
  const step = parseStep(params.get('step'))
  const query = useWeighingQueue(step, search, from, to)
  const saved = (location.state as { saved?: string } | null)?.saved

  const setStep = (value: WeighingStep) => {
    const next = new URLSearchParams(params)

    next.set('step', value)
    setParams(next, { replace: true })
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Weighbridge"
        subtitle="Mulai Penimbangan: pick a truck to weigh it in or out."
      />

      <FormSuccess message={saved ?? null} />

      <div
        role="tablist"
        aria-label="Weighing step"
        className="flex gap-1 overflow-x-auto border-b border-stone-200"
      >
        {weighingSteps.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={step === value}
            onClick={() => setStep(value)}
            className={`-mb-px border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap ${
              step === value
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-stone-600 hover:text-stone-900'
            }`}
          >
            {STEP_LABEL[value]}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Input
          aria-label="Search trucks"
          placeholder="Search registration, plate, card, driver…"
          leadingIcon={<Search className="size-4" />}
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          className="sm:w-80"
        />
        <div className="flex shrink-0 items-center gap-2 text-sm whitespace-nowrap text-stone-600">
          <label className="flex items-center gap-2">
            Registered from
            <Input
              type="date"
              aria-label="Registered from"
              value={from}
              max={to || undefined}
              onChange={(event) => setFrom(event.target.value)}
              className="w-40"
            />
          </label>
          <label className="flex items-center gap-2">
            to
            <Input
              type="date"
              aria-label="Registered to"
              value={to}
              min={from || undefined}
              onChange={(event) => setTo(event.target.value)}
              className="w-40"
            />
          </label>
        </div>
        {(from || to) && (
          <button
            type="button"
            onClick={() => {
              setFrom('')
              setTo('')
            }}
            className="text-sm text-stone-500 underline hover:text-stone-900"
          >
            Clear dates
          </button>
        )}
      </div>

      {query.isError ? (
        <ErrorState
          message={getErrorMessage(query.error, 'Unable to load the weighbridge queue.')}
          onRetry={() => void query.refetch()}
        />
      ) : query.isPending ? (
        <p className="py-10 text-center text-sm text-stone-500">Loading the weighbridge queue…</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead className="bg-stone-50 text-xs font-medium text-stone-500">
              <tr>
                <th className="px-4 py-2.5">Truck</th>
                <th className="px-4 py-2.5">Driver & transporter</th>
                <th className="px-4 py-2.5">DO</th>
                <th className="px-4 py-2.5 text-right">1st weight</th>
                <th className="px-4 py-2.5 text-right">Registered</th>
              </tr>
            </thead>
            <tbody>
              {query.data.map((row) => (
                <QueueRow
                  key={row.registrationId}
                  row={row}
                  onOpen={() => navigate(`/weighbridge/${row.registrationId}`)}
                />
              ))}
              {query.data.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-stone-500">
                    {EMPTY[step]}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
