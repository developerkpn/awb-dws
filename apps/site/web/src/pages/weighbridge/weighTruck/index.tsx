import { useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Controller, useForm, useWatch, type FieldPath } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  weighingFirstInput,
  weighingSecondInput,
  type WeighingForm,
  type WeighingSecondData,
  type WeighingSecondInput,
} from '@awb/contracts'
import { QuantityInput } from '@awb/ui'
import ErrorState from '@/components/ErrorState'
import { serverFieldErrors } from '@/hooks/registration'
import { useSaveWeight, useWeighingForm } from '@/hooks/weighbridge'
import { Button } from '@/ui/Button'
import { Field, FormError, Input } from '@/ui/Field'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle,
  Contactless,
  IdCard,
  Save,
  Scale,
  Tanker,
  Truck,
} from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import { formatKg } from '@/utils/weighbridge'
import type { WeighForm, WeighTab } from '@/types/weighbridge'
import { CancelWeighingButton } from './_components/CancelWeighingButton'
import { TareHistoryCard } from './_components/TareHistoryCard'

const TABS: [WeighTab, string][] = [
  ['dos', 'Contract / DO'],
  ['general', 'General Information'],
  ['deduction', 'Deduction'],
  ['qc', 'Quality Control / Yield'],
]

const dateTime = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
    : '—'

function Card({
  title,
  action,
  children,
  className = '',
}: {
  title: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`rounded-2xl border border-stone-200 bg-white p-5 ${className}`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-stone-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Info({
  label,
  value,
  icon,
  mono,
  className = '',
}: {
  label: string
  value: ReactNode
  icon?: ReactNode
  mono?: boolean
  className?: string
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      <p className="text-xs text-stone-500">{label}</p>
      <p
        className={`mt-0.5 flex items-center gap-1.5 truncate text-sm font-medium text-stone-900 ${mono ? 'font-mono' : ''}`}
      >
        {icon}
        {value || <span className="font-normal text-stone-400">—</span>}
      </p>
    </div>
  )
}

/** Where the truck is: registered, 1st weight, in the plant, 2nd weight. */
function Steps({ data }: { data: WeighingForm }) {
  const steps = [
    {
      label: 'Registered',
      done: true,
    },
    {
      label: '1st weight',
      done: !!data.weighing,
      current: data.step === 'FIRST',
    },
    {
      label: 'TCS process',
      done: data.step === 'SECOND',
    },
    {
      label: '2nd weight',
      done: false,
      current: data.step === 'SECOND',
    },
  ]

  return (
    <ol className="flex flex-wrap items-center gap-2 text-xs">
      {steps.map((step, index) => (
        <li key={step.label} className="flex items-center gap-2">
          {index > 0 && <span className="h-px w-5 bg-stone-300" />}
          <span
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${
              step.current
                ? 'bg-brand-600 text-white'
                : step.done
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-stone-100 text-stone-500'
            }`}
          >
            {step.done && !step.current && <CheckCircle className="size-3.5" />}
            {step.label}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Net is the difference of the two weights; deduction and NET as the server will compute them. */
function totalsOf(data: WeighingForm, typedKg: string) {
  const firstKg = data.step === 'FIRST' ? Number(typedKg) : Number(data.weighing?.firstWeightKg)
  const secondKg = data.step === 'SECOND' ? Number(typedKg) : 0
  const line = data.dos[0]

  if (!firstKg || !secondKg)
    return {
      net: 0,
      deduction: 0,
      total: 0,
      over: null,
    }

  const net = Math.abs(firstKg - secondKg)

  const deduction = line
    ? Number(line.deductionKg) + (net * Number(line.deductionPercent)) / 100
    : 0

  const total = net - deduction
  const left = line?.outstandingKg ? Number(line.outstandingKg) : null

  return {
    net,
    deduction,
    total,
    over: left !== null && total > left ? left : null,
  }
}

function TruckCard({ data }: { data: WeighingForm }) {
  return (
    <Card title="Truck & driver">
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
        <Info
          label="Vehicle No."
          value={<span className="text-base">{data.plateNumber}</span>}
          icon={<Truck className="size-4 text-stone-400" />}
        />
        <Info
          label="Card No."
          value={data.cardNumber}
          mono
          icon={<Contactless className="size-4 text-stone-400" />}
        />
        <Info label="Weighing" value={data.weighingType} />
        <Info
          label="Driver ID"
          value={data.licenseNumber}
          mono
          icon={<IdCard className="size-4 text-stone-400" />}
        />
        <Info label="Driver name" value={data.driverName} />
        <Info
          label="Tanker No."
          value={data.tankerNumber}
          icon={<Tanker className="size-4 text-stone-400" />}
        />
        <Info
          label="Transporter"
          value={[data.transporterCode, data.transporterName].filter(Boolean).join(' · ')}
          className="sm:col-span-2"
        />
        <Info label="Register date" value={dateTime(data.registeredAt)} />
      </div>
    </Card>
  )
}

function DetailsCard({ form }: { form: WeighForm }) {
  const { register, formState } = form
  const errors = formState.errors

  return (
    <Card title="Ticket details">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Delivery Note" error={errors.deliveryNote?.message}>
          <Input {...register('deliveryNote')} />
        </Field>
        <Field label="Seal No." error={errors.sealNumber?.message}>
          <Input {...register('sealNumber')} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Remark for ticket" error={errors.ticketRemark?.message}>
            <Input {...register('ticketRemark')} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Remark for Report" error={errors.reportRemark?.message}>
            <Input {...register('reportRemark')} />
          </Field>
        </div>
        <Field label="Additional Info" error={errors.additionalInfo?.message}>
          <Input {...register('additionalInfo')} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2.5 text-sm text-stone-700">
          <input
            type="checkbox"
            className="size-4 accent-brand-600"
            {...register('isDifferentEstate')}
          />
          Estate is Different
        </label>
      </div>
    </Card>
  )
}

function OtherPartyCard({ data }: { data: WeighingForm }) {
  const party = data.otherParty

  return (
    <Card title="Other Party">
      {party ? (
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
          <Info label="Gross" value={`${formatKg(party.grossKg)} kg`} />
          <Info label="Tare" value={`${formatKg(party.tareKg)} kg`} />
          <Info label="Net" value={`${formatKg(party.netKg)} kg`} />
          <Info label="Other Party Date" value={dateTime(party.weighedAt)} />
          <Info label="WB (Ref)" value={party.reference} mono className="sm:col-span-2" />
        </div>
      ) : (
        <p className="text-sm text-stone-500">No Other Party WB Slip.</p>
      )}
    </Card>
  )
}

function WeighPanel({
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

  const totals = totalsOf(data, typed ?? '')
  const weighing = data.weighing
  const party = data.otherParty
  const errors = form.formState.errors
  const isFirst = data.step === 'FIRST'

  return (
    <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-stone-200 px-5 py-4">
        <div>
          <p className="text-xs text-stone-500">Ref No.</p>
          <p className="font-mono text-xl font-bold text-stone-900">
            {weighing?.number ?? <span className="text-stone-400">New on save</span>}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-stone-500">Ref Date</p>
          <p className="text-sm font-medium text-stone-900">
            {new Date(weighing?.firstWeighedAt ?? Date.now()).toLocaleDateString('en-GB')}
          </p>
        </div>
      </div>

      <div className="space-y-4 p-5">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Report Date">
            <Input type="date" value={data.reportDate} readOnly disabled />
          </Field>
          <Field label="Weighbridge">
            <Input value={data.weighbridge ?? 'Not set up'} readOnly disabled />
          </Field>
        </div>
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

        <div className="rounded-xl bg-[#0f172a] p-4 text-white">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="font-medium tracking-wide uppercase">
              {isFirst ? '1st weight' : '2nd weight'} · kg
            </span>
            <button
              type="button"
              disabled
              title="Reading the indicator is not connected yet; type the weight shown on the indicator."
              className="flex cursor-not-allowed items-center gap-1 rounded-md border border-slate-600 px-2 py-1 text-slate-400"
            >
              <Scale className="size-3.5" />
              Read Indicator
            </button>
          </div>
          <Controller
            control={form.control}
            name="weightKg"
            render={({ field: { value, onChange, ...field } }) => (
              <QuantityInput
                {...field}
                aria-label={isFirst ? '1st weight in kg' : '2nd weight in kg'}
                autoFocus
                value={value ?? ''}
                onValueChange={onChange}
                maxDecimals={3}
                placeholder="0"
                className="mt-2 h-auto! border-0! bg-transparent! p-0! text-right font-mono text-5xl! font-bold text-[#7CFFB2]! shadow-none! ring-0! placeholder:text-slate-600"
              />
            )}
          />
          <p className="mt-1 text-right text-xs text-slate-400">
            Type the weight shown on the indicator
          </p>
        </div>
        {errors.weightKg && (
          <p role="alert" className="text-sm text-red-700">
            {errors.weightKg.message}
          </p>
        )}

        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-stone-500">1st weight</dt>
            <dd className="text-right">
              <span className="font-semibold text-stone-900 tabular-nums">
                {isFirst ? formatKg(typed || 0) : formatKg(weighing?.firstWeightKg)} kg
              </span>
              <span className="block text-xs text-stone-500">
                {weighing ? dateTime(weighing.firstWeighedAt) : 'On save'}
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

        <div className="flex items-end justify-between gap-3 rounded-xl bg-stone-100 px-4 py-3">
          <span className="text-lg font-bold text-stone-900">NET</span>
          <span className="text-3xl font-bold text-stone-900 tabular-nums">
            {formatKg(totals.total)} <span className="text-base font-medium">kg</span>
          </span>
        </div>
        <div className="flex justify-between gap-3 text-sm">
          <span className="text-stone-500" title="NET less the other-party net">
            +/- against other party
          </span>
          <span className="tabular-nums">
            {party?.netKg && totals.total ? formatKg(totals.total - Number(party.netKg)) : '0'} kg
          </span>
        </div>

        {totals.over !== null && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            NET is more than the {formatKg(totals.over)} kg left on the DO; it cannot be saved.
          </p>
        )}

        <div className="space-y-2 pt-1">
          <Button
            type="button"
            size="lg"
            fullWidth
            isLoading={isSaving}
            disabled={!data.weighbridge}
            icon={<Save className="size-5" />}
            onClick={onSave}
          >
            Save {isFirst ? '1st' : '2nd'} weight
          </Button>
          <Button type="button" variant="ghost" fullWidth onClick={onBack}>
            Back
          </Button>
          {weighing?.status === 'OPEN' && <CancelWeighingButton data={data} />}
        </div>
      </div>
    </section>
  )
}

const TH = 'px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap text-stone-500'
const TD = 'px-3 py-2.5 whitespace-nowrap'

function DoGrid({ data }: { data: WeighingForm }) {
  const weighing = data.weighing
  const single = data.dos.length === 1
  const totalQuantity = data.dos.reduce((sum, line) => sum + (Number(line.quantityKg) || 0), 0)

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[80rem] text-sm">
          <thead className="bg-stone-50">
            <tr>
              <th className={TH}>Tx</th>
              <th className={TH}>DO No.</th>
              <th className={TH}>PI/SI No.</th>
              <th className={`${TH} text-right`}>O/S DO</th>
              <th className={TH}>Commodity</th>
              <th className={TH}>R.Code</th>
              <th className={TH}>Relation Name</th>
              <th className={TH}>Contract</th>
              <th className={`${TH} text-right`}>Other Party Net</th>
              <th className={`${TH} text-right`}>Factory Bruto</th>
              <th className={`${TH} text-right`}>Factory Tarra</th>
              <th className={`${TH} text-right`}>Factory Net</th>
              <th className={TH}>Transporter Code</th>
            </tr>
          </thead>
          <tbody>
            {data.dos.map((line) => (
              <tr key={line.lineNumber} className="border-t border-stone-100">
                <td className={TD}>
                  <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs font-semibold text-stone-700">
                    {line.transactionCode}
                  </span>
                </td>
                <td className={`${TD} font-mono text-xs`}>{line.doNumber}</td>
                <td className={TD}>{line.piNumber || '—'}</td>
                <td className={`${TD} text-right font-semibold tabular-nums`}>
                  {line.outstandingKg === null ? '—' : formatKg(line.outstandingKg)}
                </td>
                <td className={TD}>
                  <span className="font-mono text-xs">{line.commodityCode}</span>
                  <span className="block text-xs text-stone-500">{line.commodityName}</span>
                </td>
                <td className={`${TD} font-mono text-xs`}>{line.relationCode}</td>
                <td className={TD}>{line.relationName}</td>
                <td className={TD}>{line.contractNumber || '—'}</td>
                <td className={`${TD} text-right tabular-nums`}>
                  {formatKg(line.otherPartyNet ?? 0)}
                </td>
                <td className={`${TD} text-right tabular-nums`}>
                  {formatKg(single ? (weighing?.grossKg ?? 0) : 0)}
                </td>
                <td className={`${TD} text-right tabular-nums`}>
                  {formatKg(single ? (weighing?.tareKg ?? 0) : 0)}
                </td>
                <td className={`${TD} text-right tabular-nums`}>
                  {formatKg(single ? (weighing?.netKg ?? 0) : 0)}
                </td>
                <td className={TD}>{line.transporterCode || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-1 border-t border-stone-200 bg-stone-50 px-4 py-3 text-sm">
        <p>
          <span className="text-stone-500">Total WB DO</span>{' '}
          <span className="font-semibold">{data.dos.length}</span>
        </p>
        <p>
          <span className="text-stone-500">Total DO Qty</span>{' '}
          <span className="font-semibold tabular-nums">{formatKg(totalQuantity)} kg</span>
        </p>
        <p className="ml-auto">
          <span className="text-stone-500">Total Allocated Factory Nett</span>{' '}
          <span className="font-semibold tabular-nums">{formatKg(weighing?.netKg ?? 0)} kg</span>
        </p>
      </div>
    </>
  )
}

function GeneralTab({ data }: { data: WeighingForm }) {
  return (
    <div className="grid gap-4 p-5 sm:grid-cols-3">
      <Info
        label="Storage"
        value={
          data.destination
            ? [data.destination.code, data.destination.name].filter(Boolean).join(' · ')
            : null
        }
        className="sm:col-span-3"
      />
    </div>
  )
}

function DeductionTab({ data }: { data: WeighingForm }) {
  const rows = data.dos.flatMap((line) =>
    line.deductions.map((item) => ({
      ...item,
      doNumber: line.doNumber,
    })),
  )

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[48rem] text-sm">
        <thead className="bg-stone-50">
          <tr>
            <th className={TH}>Code</th>
            <th className={TH}>Name</th>
            <th className={`${TH} text-right`}>%</th>
            <th className={`${TH} text-right`}>Deduction (Kg)</th>
            <th className={`${TH} text-right`}>Qty of Unit</th>
            <th className={TH}>Retur</th>
            <th className={TH}>Do_No</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item, index) => (
            <tr key={`${item.doNumber}-${index}`} className="border-t border-stone-100">
              <td className={`${TD} font-mono text-xs`}>{item.code}</td>
              <td className={TD}>{item.name}</td>
              <td className={`${TD} text-right tabular-nums`}>{item.percent ?? '—'}</td>
              <td className={`${TD} text-right tabular-nums`}>{formatKg(item.deductionKg ?? 0)}</td>
              <td className={`${TD} text-right tabular-nums`}>{item.unitQuantity ?? '—'}</td>
              <td className={TD}>{item.isReturn ? 'Yes' : 'No'}</td>
              <td className={`${TD} font-mono text-xs`}>{item.doNumber}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                No deductions entered at registration.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

function QualityTab({ data, form }: { data: WeighingForm; form: WeighForm }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[48rem] text-sm">
        <thead className="bg-stone-50">
          <tr>
            <th className={TH}>Q.C. Code</th>
            <th className={TH}>Quality Control Name</th>
            <th className={TH}>Contract Specification</th>
            <th className={TH}>Estate</th>
            <th className={TH}>Factory</th>
            <th className={TH}>Deduct Net</th>
          </tr>
        </thead>
        <tbody>
          {data.qualities.map((quality, index) => (
            <tr key={quality.code} className="border-t border-stone-100">
              <td className={`${TD} font-mono text-xs`}>{quality.code}</td>
              <td className={TD}>{quality.name}</td>
              <td className={TD}>{quality.sapSpecification || '—'}</td>
              <td className={TD}>{quality.estateValue || '—'}</td>
              <td className={TD}>
                {data.step === 'SECOND' ? (
                  <Input
                    aria-label={`Factory value ${quality.code}`}
                    inputMode="decimal"
                    className="w-28"
                    {...form.register(`qualities.${index}.factoryValue`)}
                  />
                ) : (
                  <span className="text-xs text-stone-400">At 2nd weight</span>
                )}
              </td>
              <td className={TD}>{quality.isNetDeduction ? 'Yes' : 'No'}</td>
            </tr>
          ))}
          {data.qualities.length === 0 && (
            <tr>
              <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                This DO has no QC items.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

function WeighTruckForm({ data }: { data: WeighingForm }) {
  const navigate = useNavigate()
  const save = useSaveWeight(data.registrationId, data.step)
  const [tab, setTab] = useState<WeighTab>('dos')
  const [serverError, setServerError] = useState<string | null>(null)
  const back = () => navigate(`/weighbridge?step=${data.step}`)

  const form: WeighForm = useForm<WeighingSecondInput, unknown, WeighingSecondData>({
    resolver: zodResolver(
      data.step === 'FIRST' ? weighingFirstInput : weighingSecondInput,
    ) as never,
    defaultValues: {
      weightKg: '',
      deliveryNote: data.deliveryNote ?? '',
      isDifferentEstate: data.isDifferentEstate,
      ticketRemark: data.ticketRemark ?? '',
      reportRemark: data.reportRemark ?? '',
      sealNumber: data.sealNumber ?? '',
      additionalInfo: data.additionalInfo ?? '',
      qualities: data.qualities.map((quality) => ({
        code: quality.code,
        factoryValue: quality.factoryValue ?? '',
      })),
    },
  })

  const onValid = async (values: WeighingSecondData) => {
    setServerError(null)

    try {
      const saved = await save.mutateAsync(values)

      navigate(`/weighbridge?step=${data.step}`, {
        state: {
          saved:
            data.step === 'FIRST'
              ? `${data.plateNumber}: 1st weight saved on ${saved.weighingNumber}.`
              : `${data.plateNumber}: 2nd weight saved on ${saved.weighingNumber}, net ${formatKg(saved.netKg)} kg.${saved.isOverTare ? ' Marked over tare.' : ''}`,
        },
      })
    } catch (error) {
      for (const [key, messages] of Object.entries(serverFieldErrors(error))) {
        if (messages?.[0])
          form.setError(key as FieldPath<WeighingSecondInput>, { message: messages[0] })
      }

      setServerError(getErrorMessage(error, 'Unable to save the weight.'))
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <button
            type="button"
            onClick={back}
            className="flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900"
          >
            <ArrowLeft className="size-4" />
            Weighbridge
          </button>
          <h1 className="text-xl font-semibold text-stone-900">
            {data.step === 'FIRST' ? '1st' : '2nd'} weight transaction ({data.weighingType})
          </h1>
          <p className="text-sm text-stone-500">
            <span className="font-semibold text-stone-900">{data.plateNumber}</span>
            <span className="mx-2">·</span>
            <span className="font-mono">{data.registrationNumber}</span>
          </p>
        </div>
        <Steps data={data} />
      </div>

      <FormError message={serverError} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-5">
          <TruckCard data={data} />
          <TareHistoryCard data={data} form={form} />
          <DetailsCard form={form} />
          <OtherPartyCard data={data} />
        </div>
        <div>
          <WeighPanel
            data={data}
            form={form}
            isSaving={save.isPending}
            onSave={() => void form.handleSubmit(onValid)()}
            onBack={back}
          />
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <div
          role="tablist"
          aria-label="Transaction tabs"
          className="flex gap-1 overflow-x-auto border-b border-stone-200 px-3"
        >
          {TABS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`-mb-px border-b-2 px-3 py-3 text-sm font-medium whitespace-nowrap ${
                tab === value
                  ? 'border-brand-600 text-brand-700'
                  : 'border-transparent text-stone-500 hover:text-stone-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === 'dos' && <DoGrid data={data} />}
        {tab === 'general' && <GeneralTab data={data} />}
        {tab === 'deduction' && <DeductionTab data={data} />}
        {tab === 'qc' && <QualityTab data={data} form={form} />}
      </section>
    </div>
  )
}

export default function WeighTruck() {
  const { registrationId = '' } = useParams()
  const navigate = useNavigate()
  const query = useWeighingForm(registrationId)

  if (query.isError)
    return (
      <div className="space-y-6">
        <Button variant="ghost" size="sm" onClick={() => navigate('/weighbridge')}>
          <ArrowLeft className="size-4" />
          Back
        </Button>
        <ErrorState
          message={getErrorMessage(query.error, 'Unable to open this truck.')}
          onRetry={() => void query.refetch()}
        />
      </div>
    )

  if (query.isPending)
    return <p className="py-10 text-center text-sm text-stone-500">Loading the truck…</p>

  return <WeighTruckForm key={query.data.step} data={query.data} />
}
