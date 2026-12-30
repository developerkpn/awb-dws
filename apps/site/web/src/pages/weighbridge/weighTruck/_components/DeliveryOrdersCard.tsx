import { t } from '@awb/i18n'
import type { ReactNode } from 'react'
import type { WeighingDoLine, WeighingForm } from '@awb/contracts'
import { Package } from '@/ui/icons'
import { poDoLabel, poLabel } from '@/utils/registration'
import { formatKg } from '@/utils/weighbridge'
import { DetailCard, DetailInfo } from '@/components/DetailPage'

function deduction(line: WeighingDoLine) {
  const parts = [
    Number(line.deductionKg) > 0 && `${formatKg(line.deductionKg)} kg`,
    Number(line.deductionPercent) > 0 && `${Number(line.deductionPercent)}%`,
  ].filter(Boolean)

  return parts.length ? parts.join(' + ') : t('common.none')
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
            {line.commodityName || line.commodityCode || t('common.no_commodity')}
          </span>
        </p>
        <p className="mt-1 truncate font-mono text-xs text-stone-500">
          {poDoLabel(line.doNumber, line.poNumber, line.poItem)}
          {line.commodityCode && ` · ${line.commodityCode}`}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        <DetailInfo
          label={t('common.relation')}
          value={line.relationName}
          sub={line.relationCode}
          className="col-span-2"
        />
        <DetailInfo label="PO" value={poLabel(line.poNumber, line.poItem)} />
        <DetailInfo label={t('common.contract')} value={line.contractNumber} />
        {(line.piNumber || line.estate || ownTransporter) && (
          <>
            <DetailInfo label={t('weighbridge.pi_si_no')} value={line.piNumber} />
            <DetailInfo label={t('common.estate')} value={line.estate} className="col-span-2" />
            {ownTransporter && (
              <DetailInfo label={t('weighbridge.transporter_on_do')} value={line.transporterCode} />
            )}
          </>
        )}
      </dl>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-stone-50 px-4 py-3 sm:grid-cols-4">
        <Figure label={t('weighbridge.left_on_do')} value={kg(line.outstandingKg)} strong />
        <Figure label={t('weighbridge.do_quantity')} value={kg(line.quantityKg)} />
        <Figure label={t('weighbridge.other_party_net')} value={kg(line.otherPartyNet)} />
        <Figure label={t('common.deduction')} value={deduction(line)} />
        {(line.loadingNoteNumber || line.netKg !== null) && (
          <>
            <Figure label={t('weighbridge.loading_note')} value={line.loadingNoteNumber ?? '—'} />
            <Figure label={t('weighbridge.planned')} value={kg(line.loadingNotePlannedKg)} />
            <Figure
              label={t('weighbridge.limit_at_weigh_out')}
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
            <Figure label={t('weighbridge.net_on_this_do')} value={kg(line.netKg)} strong />
          </>
        )}
        {line.receivedKg !== null && Number(line.deductedKg) > 0 && (
          <>
            <Figure label={t('weighbridge.gross_less_tare')} value={kg(line.receivedKg)} />
            <Figure label={t('weighbridge.deducted_on_this_do')} value={kg(line.deductedKg)} />
          </>
        )}
      </dl>
    </div>
  )
}

/** The truck's DOs; the net fills them in this order, each up to its limit. */
export function DeliveryOrdersCard({ data }: { data: WeighingForm }) {
  return (
    <DetailCard
      flush
      icon={<Package className="size-4 text-stone-400" />}
      title={
        <>
          {t('weighbridge.delivery_orders')}
          {data.dos.length > 1 && (
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600">
              {data.dos.length}
            </span>
          )}
        </>
      }
    >
      <div className="divide-y divide-stone-100">
        {data.dos.map((line) => (
          <DoLine key={line.lineNumber} line={line} transporterCode={data.transporterCode} />
        ))}
        {data.dos.length === 0 && (
          <p className="px-5 py-6 text-sm text-stone-500">
            {t('weighbridge.no_do_on_this_registration')}
          </p>
        )}
      </div>
    </DetailCard>
  )
}
