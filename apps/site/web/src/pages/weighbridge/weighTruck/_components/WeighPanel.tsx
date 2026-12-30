import { t } from '@awb/i18n'
import type { ReactNode } from 'react'
import { Controller, useWatch } from 'react-hook-form'
import type { WeighingForm } from '@awb/contracts'
import { QuantityInput } from '@awb/ui'
import { Button } from '@/ui/Button'
import { Field, Input } from '@/ui/Field'
import { AlertTriangle, Save, Scale } from '@/ui/icons'
import { useReadIndicator } from '@/hooks/weighbridge'
import { getErrorMessage } from '@/utils/errorHandler'
import { formatKg, weighOutTotals } from '@/utils/weighbridge'
import type { WeighForm } from '@/types/weighbridge'
import { DETAIL_CARD } from '@/components/DetailPage'
import { formatTimestamp } from '@/utils/date'

/** Net is the difference of the two weights; deduction and NET as the server will compute them. */
function totalsOf(data: WeighingForm, typedKg: string) {
  const firstKg = data.step === 'FIRST' ? Number(typedKg) : Number(data.weighing?.firstWeightKg)
  const secondKg = data.step === 'SECOND' ? Number(typedKg) : 0

  if (!firstKg || !secondKg)
    return {
      net: 0,
      deduction: 0,
      total: 0,
      over: null,
    }

  const net = Math.abs(firstKg - secondKg)

  return {
    net,
    ...weighOutTotals(data.dos, net),
  }
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <p className="text-xs text-stone-500">{label}</p>
      <div className="mt-0.5 truncate text-sm font-semibold text-stone-900">{children}</div>
    </div>
  )
}

export function WeighPanel({
  data,
  form,
  isSaving,
  onSave,
  onBack,
}: {
  data: WeighingForm
  form: WeighForm
  isSaving: boolean
  onSave: () => void
  onBack: () => void
}) {
  const typed = useWatch({
    control: form.control,
    name: 'weightKg',
  })

  const indicator = useReadIndicator()

  const readIndicator = () =>
    indicator.mutate(undefined, {
      onSuccess: ({ weightKg }) =>
        form.setValue('weightKg', weightKg, {
          shouldDirty: true,
          shouldValidate: true,
        }),
    })

  const totals = totalsOf(data, typed ?? '')
  const weighing = data.weighing
  const party = data.otherParty
  const errors = form.formState.errors
  const isFirst = data.step === 'FIRST'
  const label = isFirst ? t('weighbridge.1st_weight') : t('weighbridge.2nd_weight')

  return (
    <section className={`overflow-hidden ${DETAIL_CARD}`}>
      <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] divide-x divide-stone-100 border-b border-stone-200">
        <Fact label={t('common.weighbridge')}>
          {data.weighbridge ? (
            <span className="text-emerald-700">{data.weighbridge}</span>
          ) : (
            <span className="text-red-700">{t('weighbridge.not_set_up')}</span>
          )}
        </Fact>
        <Fact label={t('weighbridge.report_date')}>
          {new Date(`${data.reportDate}T00:00:00`).toLocaleDateString('en-GB')}
        </Fact>
        <Fact label={t('weighbridge.ref_no')}>
          {weighing ? (
            <span className="font-mono" title={formatTimestamp(weighing.firstWeighedAt)}>
              {weighing.number}
            </span>
          ) : (
            <span className="font-normal text-stone-400">{t('weighbridge.new_on_save')}</span>
          )}
        </Fact>
      </div>

      <div className="space-y-4 p-5">
        {!data.weighbridge && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {t('weighbridge.pc_not_set_up', {
              pcIp: data.pcIp || t('weighbridge.unknown_address'),
            })}
          </p>
        )}

        <div
          className={`rounded-xl border bg-white p-4 transition-colors focus-within:border-stone-500 focus-within:ring-4 focus-within:ring-stone-200 ${
            errors.weightKg ? 'border-red-400' : 'border-stone-300'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-semibold tracking-wide text-stone-600 uppercase">
              {label}
            </span>
            <button
              type="button"
              disabled={!data.weighbridge || data.hold !== null || indicator.isPending}
              onClick={readIndicator}
              className="flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:border-stone-200 disabled:text-stone-400"
            >
              <Scale className="size-3.5" />
              {indicator.isPending ? t('weighbridge.reading') : t('weighbridge.read_indicator')}
            </button>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <Controller
              control={form.control}
              name="weightKg"
              render={({ field: { value, onChange, ...field } }) => (
                <QuantityInput
                  {...field}
                  aria-label={t('weighbridge.in_kg', { label })}
                  autoFocus
                  value={value ?? ''}
                  onValueChange={onChange}
                  maxDecimals={3}
                  placeholder="0"
                  className="h-auto! min-w-0 flex-1 border-0! bg-transparent! p-0! text-right font-mono text-5xl! font-bold text-stone-900! shadow-none! ring-0! placeholder:text-stone-300"
                />
              )}
            />
            <span className="text-lg font-semibold text-stone-500">kg</span>
          </div>
          <p className="mt-1 text-right text-xs text-stone-500">
            {t('weighbridge.read_the_indicator_or_type')}
          </p>
        </div>
        {indicator.isError && (
          <p role="alert" className="text-sm text-red-700">
            {getErrorMessage(indicator.error, t('weighbridge.unable_to_read_the_indicator'))}
          </p>
        )}
        {errors.weightKg && (
          <p role="alert" className="text-sm text-red-700">
            {errors.weightKg.message}
          </p>
        )}
        {data.isUnmannedLane && (
          <Field
            label={t('weighbridge.reason_for_manual_weight')}
            error={errors.manualReason?.message}
          >
            <Input
              {...form.register('manualReason')}
              placeholder={t('weighbridge.this_weighbridge_weighs_unmanned_why')}
            />
          </Field>
        )}

        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">{t('weighbridge.1st_weight')}</dt>
            <dd className="text-right">
              <span className="font-semibold text-stone-900 tabular-nums">
                {isFirst ? formatKg(typed || 0) : formatKg(weighing?.firstWeightKg)} kg
              </span>
              <span className="block text-xs text-stone-500">
                {weighing
                  ? `${formatTimestamp(weighing.firstWeighedAt)} · ${weighing.firstWeighbridge}`
                  : t('weighbridge.on_save')}
              </span>
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">{t('weighbridge.2nd_weight')}</dt>
            <dd className="text-right">
              <span className="font-semibold text-stone-900 tabular-nums">
                {isFirst ? '—' : `${formatKg(typed || 0)} kg`}
              </span>
              <span className="block text-xs text-stone-500">
                {isFirst ? t('weighbridge.at_weigh_out') : t('weighbridge.on_save')}
              </span>
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-stone-100 pt-2">
            <dt className="text-stone-500">{t('common.net')}</dt>
            <dd className="tabular-nums">{formatKg(totals.net)} kg</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">{t('common.deduction')}</dt>
            <dd className="tabular-nums">− {formatKg(totals.deduction)} kg</dd>
          </div>
        </dl>

        <div className="rounded-xl bg-stone-100 px-4 py-3">
          <div className="flex items-end justify-between gap-3">
            <span className="text-sm font-bold tracking-wide text-stone-900">
              {t('weighbridge.net')}
            </span>
            <span className="text-3xl font-bold text-stone-900 tabular-nums">
              {formatKg(totals.total)} <span className="text-base font-medium">kg</span>
            </span>
          </div>
          <div className="mt-1 flex justify-between gap-3 text-xs text-stone-500">
            <span title={t('weighbridge.net_less_the_other_party')}>
              {t('weighbridge.against_other_party')}
            </span>
            <span className="tabular-nums">
              {party?.netKg && totals.total ? formatKg(totals.total - Number(party.netKg)) : '0'} kg
            </span>
          </div>
        </div>

        {totals.over !== null && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {t('weighbridge.net_over_do', {
              kg: formatKg(totals.over),
              dos: data.dos.length > 1 ? t('weighbridge.its_dos') : t('weighbridge.the_do'),
            })}
          </p>
        )}

        <div className="space-y-2">
          <Button
            type="button"
            size="lg"
            fullWidth
            isLoading={isSaving}
            disabled={!data.weighbridge || data.hold !== null}
            icon={<Save className="size-5" />}
            onClick={onSave}
          >
            {t('weighbridge.save_with_label', { label })}
          </Button>
          <Button type="button" variant="ghost" fullWidth onClick={onBack}>
            {t('common.back')}
          </Button>
        </div>
      </div>
    </section>
  )
}
