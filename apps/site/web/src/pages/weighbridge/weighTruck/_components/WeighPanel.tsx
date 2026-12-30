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
  const label = isFirst ? '1st weight' : '2nd weight'

  return (
    <section className={`overflow-hidden ${DETAIL_CARD}`}>
      <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] divide-x divide-stone-100 border-b border-stone-200">
        <Fact label="Weighbridge">
          {data.weighbridge ? (
            <span className="text-emerald-700">{data.weighbridge}</span>
          ) : (
            <span className="text-red-700">Not set up</span>
          )}
        </Fact>
        <Fact label="Report date">
          {new Date(`${data.reportDate}T00:00:00`).toLocaleDateString('en-GB')}
        </Fact>
        <Fact label="Ref No.">
          {weighing ? (
            <span className="font-mono" title={formatTimestamp(weighing.firstWeighedAt)}>
              {weighing.number}
            </span>
          ) : (
            <span className="font-normal text-stone-400">New on save</span>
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
            This PC ({data.pcIp || 'unknown address'}) is not set up for a weighbridge. Ask an admin
            to set it as the PC IP of its weighbridge controllers.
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
              {indicator.isPending ? 'Reading…' : 'Read indicator'}
            </button>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <Controller
              control={form.control}
              name="weightKg"
              render={({ field: { value, onChange, ...field } }) => (
                <QuantityInput
                  {...field}
                  aria-label={`${label} in kg`}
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
            Read the indicator, or type the weight it shows
          </p>
        </div>
        {indicator.isError && (
          <p role="alert" className="text-sm text-red-700">
            {getErrorMessage(indicator.error, 'Unable to read the indicator.')}
          </p>
        )}
        {errors.weightKg && (
          <p role="alert" className="text-sm text-red-700">
            {errors.weightKg.message}
          </p>
        )}
        {data.isUnmannedLane && (
          <Field label="Reason for manual weight" error={errors.manualReason?.message}>
            <Input
              {...form.register('manualReason')}
              placeholder="This weighbridge weighs unmanned; why is the weight typed here?"
            />
          </Field>
        )}

        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">1st weight</dt>
            <dd className="text-right">
              <span className="font-semibold text-stone-900 tabular-nums">
                {isFirst ? formatKg(typed || 0) : formatKg(weighing?.firstWeightKg)} kg
              </span>
              <span className="block text-xs text-stone-500">
                {weighing
                  ? `${formatTimestamp(weighing.firstWeighedAt)} · ${weighing.firstWeighbridge}`
                  : 'On save'}
              </span>
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">2nd weight</dt>
            <dd className="text-right">
              <span className="font-semibold text-stone-900 tabular-nums">
                {isFirst ? '—' : `${formatKg(typed || 0)} kg`}
              </span>
              <span className="block text-xs text-stone-500">
                {isFirst ? 'At weigh-out' : 'On save'}
              </span>
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-stone-100 pt-2">
            <dt className="text-stone-500">Net</dt>
            <dd className="tabular-nums">{formatKg(totals.net)} kg</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">Deduction</dt>
            <dd className="tabular-nums">− {formatKg(totals.deduction)} kg</dd>
          </div>
        </dl>

        <div className="rounded-xl bg-stone-100 px-4 py-3">
          <div className="flex items-end justify-between gap-3">
            <span className="text-sm font-bold tracking-wide text-stone-900">NET</span>
            <span className="text-3xl font-bold text-stone-900 tabular-nums">
              {formatKg(totals.total)} <span className="text-base font-medium">kg</span>
            </span>
          </div>
          <div className="mt-1 flex justify-between gap-3 text-xs text-stone-500">
            <span title="NET less the other-party net">+/- against other party</span>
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
            NET is more than the {formatKg(totals.over)} kg allowed on{' '}
            {data.dos.length > 1 ? 'its DOs' : 'the DO'}; it cannot be saved. The truck unloads the
            extra and weighs out again.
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
            Save {label}
          </Button>
          <Button type="button" variant="ghost" fullWidth onClick={onBack}>
            Back
          </Button>
        </div>
      </div>
    </section>
  )
}
