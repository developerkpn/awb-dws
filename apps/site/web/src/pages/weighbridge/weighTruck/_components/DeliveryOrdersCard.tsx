import type { ReactNode } from 'react'
import type { WeighingDoLine, WeighingForm } from '@awb/contracts'
import { MapPin, Package } from '@/ui/icons'
import { formatKg } from '@/utils/weighbridge'
import { DetailCard, DetailInfo } from '@/components/DetailPage'

function deduction(line: WeighingDoLine) {
  const parts = [
    Number(line.deductionKg) > 0 && `${formatKg(line.deductionKg)} kg`,
    Number(line.deductionPercent) > 0 && `${Number(line.deductionPercent)}%`,
  ].filter(Boolean)

  return parts.length ? parts.join(' + ') : 'None'
}

function Figure({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd
        className={`mt-0.5 tabular-nums ${strong ? 'text-base font-semibold text-stone-900' : 'text-sm font-medium text-stone-800'}`}
      >
        {value}
      </dd>
    </div>
  )
}

const kg = (value: string | null) => (value === null ? '—' : `${formatKg(value)} kg`)

function DoLine({
  line,
  transporterCode,
}: {
  line: WeighingDoLine
  transporterCode: string | null
}) {
  const ownTransporter = line.transporterCode && line.transporterCode !== transporterCode

  return (
    <div className="space-y-4 px-5 py-4">
      <div className="min-w-0">
        <p className="flex items-center gap-2">
          <span
            title={line.transactionName ?? undefined}
            className="rounded bg-stone-100 px-1.5 py-0.5 text-xs font-semibold text-stone-700"
          >
            {line.transactionCode}
          </span>
          <span className="truncate font-semibold text-stone-900">
            {line.commodityName || line.commodityCode || 'No commodity'}
          </span>
        </p>
        <p className="mt-1 truncate font-mono text-xs text-stone-500">
          {line.doNumber}
          {line.commodityCode && ` · ${line.commodityCode}`}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        <DetailInfo
          label="Relation"
          value={line.relationName}
          sub={line.relationCode}
          className="col-span-2"
        />
        <DetailInfo label="Contract" value={line.contractNumber} />
        <DetailInfo label="PI / SI No." value={line.piNumber} />
        {(line.estate || ownTransporter) && (
          <>
            <DetailInfo label="Estate" value={line.estate} className="col-span-2" />
            {ownTransporter && (
              <DetailInfo label="Transporter on DO" value={line.transporterCode} />
            )}
          </>
        )}
      </dl>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-stone-50 px-4 py-3 sm:grid-cols-4">
        <Figure label="Left on DO" value={kg(line.outstandingKg)} strong />
        <Figure label="DO quantity" value={kg(line.quantityKg)} />
        <Figure label="Other party net" value={kg(line.otherPartyNet)} />
        <Figure label="Deduction" value={deduction(line)} />
        {(line.loadingNoteNumber || line.netKg !== null) && (
          <>
            <Figure label="Loading note" value={line.loadingNoteNumber ?? '—'} />
            <Figure label="Planned" value={kg(line.loadingNotePlannedKg)} />
            <Figure
              label="Limit at weigh out"
              value={
                <>
                  {kg(line.limitKg)}
                  {line.loadingNotePlannedKg !== null && (
                    <span className="ml-1 text-xs font-normal text-stone-500">
                      +{Number(line.overDeliveryPercent ?? 0)}%
                    </span>
                  )}
                </>
              }
            />
            <Figure label="Net on this DO" value={kg(line.netKg)} strong />
          </>
        )}
        {line.receivedKg !== null && Number(line.deductedKg) > 0 && (
          <>
            <Figure label="Gross less tare on this DO" value={kg(line.receivedKg)} />
            <Figure label="Deducted on this DO" value={kg(line.deductedKg)} />
          </>
        )}
      </dl>
    </div>
  )
}

/** The truck's DOs; the net fills them in this order, each up to its limit. */
export function DeliveryOrdersCard({ data }: { data: WeighingForm }) {
  const storage = data.destination
    ? [data.destination.code, data.destination.name].filter(Boolean).join(' · ')
    : null

  return (
    <DetailCard
      flush
      icon={<Package className="size-4 text-stone-400" />}
      title={
        <>
          Delivery orders
          {data.dos.length > 1 && (
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600">
              {data.dos.length}
            </span>
          )}
        </>
      }
      action={
        storage && (
          <span className="flex items-center gap-1 text-sm text-stone-600">
            <MapPin className="size-4 text-stone-400" />
            <span className="text-stone-500">Storage</span>
            <span className="font-medium text-stone-900">{storage}</span>
          </span>
        )
      }
    >
      <div className="divide-y divide-stone-100">
        {data.dos.map((line) => (
          <DoLine key={line.lineNumber} line={line} transporterCode={data.transporterCode} />
        ))}
        {data.dos.length === 0 && (
          <p className="px-5 py-6 text-sm text-stone-500">No DO on this registration.</p>
        )}
      </div>
    </DetailCard>
  )
}
