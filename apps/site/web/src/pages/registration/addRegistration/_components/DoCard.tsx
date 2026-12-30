import { t } from '@awb/i18n'
import { useWatch } from 'react-hook-form'
import type { ContractMaster } from '@awb/contracts'
import { DecimalInput } from '@/components/DecimalInput'
import LookupField from '@/components/LookupField'
import { useMasterList } from '@/hooks/master'
import { useTransactionTypes } from '@/hooks/registration'
import { Button } from '@/ui/Button'
import { Field, Input } from '@/ui/Field'
import { Lock, Pencil, Trash } from '@/ui/icons'
import { poDoLabel, poLabel, transactionRule } from '@/utils/registration'
import type { DoCardProps, DoTextField } from '@/types/registration'
import { formatKg } from './defaults'
import { Disclosure } from './Disclosure'
import { LoadingNoteField } from './LoadingNoteField'
import { ToleranceField } from './ToleranceField'

const pick = {
  shouldDirty: true,
  shouldValidate: true,
} as const

export function DoCard({
  form,
  index,
  ticket,
  expanded,
  onExpand,
  onCollapse,
  onRemove,
}: DoCardProps) {
  const { control, register, formState, getValues, setValue, trigger } = form

  const value = useWatch({
    control,
    name: `dos.${index}`,
  })

  const errors = formState.errors.dos?.[index]
  const doNumber = value?.doNumber ?? ''
  const code = value?.transactionCode?.toUpperCase() ?? ''
  const types = useTransactionTypes()
  const needsNote = transactionRule(types, code).requiresLoadingNote

  const contract = useMasterList(
    'contract',
    {
      search: doNumber,
      limit: 5,
    },
    expanded && !!doNumber,
  )

  const picked = contract.data?.items.find((row) => row.doNumber === doNumber)

  const choose = (row: ContractMaster) => {
    const set = (name: DoTextField, next: string | null) =>
      setValue(`dos.${index}.${name}`, next ?? '', pick)

    // A loading note and PI/SI belong to one DO, so a different DO starts from its own.
    if (row.doNumber !== doNumber) {
      set('loadingNoteNumber', '')
      set('overDeliveryPercent', '')
      set('piNumber', row.piNumber)
    }

    set('doNumber', row.doNumber)
    set('poNumber', row.poNumber)
    set('poItem', row.poItem)
    set('transactionCode', row.transactionCode)
    set('transactionName', row.transactionName)
    set('commodityCode', row.commodityCode)
    set('commodityName', row.commodityName)
    set('contractNumber', row.contractNumber)
    set('relationCode', row.relationCode)
    set('relationName', row.relationName)
    set('transporterCode', row.transporterCode)
    set('estate', row.estateName ?? row.estateCode)

    // The ticket has one net, so it only fits a truck with one PO/DO; a typed net stays.
    if (ticket?.netKg && ticket.netKg > 0 && !others.length && !value?.factoryNet)
      set('factoryNet', String(ticket.netKg))
  }

  const done = async () => {
    if (await trigger(`dos.${index}`)) onCollapse()
  }

  const poText = poLabel(value?.poNumber, value?.poItem)
  const display = doNumber ? poDoLabel(doNumber, value?.poNumber, value?.poItem) : ''
  const title = display || `PO / DO ${index + 1}`

  const others = (getValues('dos') ?? []).filter((_, position) => position !== index)

  // One truck follows one flow, so every DO must share the transaction type of the others.
  const sharedType = others.find((line) => line.transactionCode)?.transactionCode?.toUpperCase()
  const taken = new Set(others.map((line) => line.doNumber?.trim().toUpperCase()))

  const deduction = value?.deductionKg
    ? `${formatKg(Number(value.deductionKg))} kg`
    : value?.deductionPercent
      ? `${value.deductionPercent}%`
      : null

  if (!expanded) {
    return (
      <div
        className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 ${
          errors ? 'border-brand-200 bg-brand-50/40' : 'border-stone-200'
        }`}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-stone-900">{title}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-stone-500">
            {code && (
              <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs font-semibold text-stone-700">
                {code}
              </span>
            )}
            <span>{value?.commodityName || value?.commodityCode || t('common.no_commodity')}</span>
            {value?.relationName && <span>· {value.relationName}</span>}
            {value?.factoryNet && (
              <span>
                {t('registration.mill_net_kg_with_factory_net', {
                  factoryNet: formatKg(Number(value.factoryNet)),
                })}
              </span>
            )}
            {needsNote && value?.overDeliveryPercent && (
              <span>
                {t('registration.tolerance', { overDeliveryPercent: value.overDeliveryPercent })}
              </span>
            )}
            {deduction && <span>{t('registration.deduction_with_deduction', { deduction })}</span>}
          </p>
          {errors && (
            <p className="mt-1 text-xs text-brand-700">
              {t('registration.some_fields_need_fixing')}
            </p>
          )}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onExpand}>
          <Pencil className="size-4" />
          {t('common.edit')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={t('registration.remove_with_title', { title })}
          onClick={onRemove}
        >
          <Trash className="size-4 text-rose-600" />
        </Button>
      </div>
    )
  }

  const quantity = picked?.quantityKg
    ? `${formatKg(Number(picked.quantityKg))} kg${picked.tolerancePercent ? ` ± ${picked.tolerancePercent}%` : ''}`
    : undefined

  // Label, value, code and whether the row spans both columns; long names get the full width.
  const details: [string, string | null | undefined, string | null | undefined, boolean][] = [
    [t('common.commodity'), value?.commodityName, value?.commodityCode, true],
    ['Buyer/seller', value?.relationName, value?.relationCode, true],
    ['PO', poText, null, false],
    ['DO', doNumber, null, false],
    [t('common.contract'), value?.contractNumber, null, false],
    [t('common.estate'), value?.estate, null, false],
    [t('common.transporter'), value?.transporterCode, null, false],
    [t('common.quantity'), quantity, null, false],
  ]

  return (
    <div className="space-y-5 rounded-xl border border-stone-300 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-stone-900">PO / DO {index + 1}</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={t('registration.remove_po_do', { index: index + 1 })}
          onClick={onRemove}
        >
          <Trash className="size-4 text-rose-600" />
        </Button>
      </div>

      <LookupField
        kind="contract"
        label={t('registration.po_do_number')}
        required
        value={doNumber}
        display={display || undefined}
        placeholder={
          sharedType
            ? t('registration.search_a_po_do_contract_or_pi', { sharedType })
            : t('registration.search_a_po_do_contract')
        }
        error={errors?.doNumber?.message ?? errors?.transactionCode?.message}
        filter={(row) =>
          !row.isClosed &&
          !taken.has(row.doNumber) &&
          (!sharedType || row.transactionCode === sharedType)
        }
        toOption={(row) => ({
          value: row.doNumber,
          label: poDoLabel(row.doNumber, row.poNumber, row.poItem),
          description:
            [
              row.transactionCode,
              row.commodityName ?? row.commodityCode,
              row.relationName ?? row.relationCode,
            ]
              .filter(Boolean)
              .join(' · ') || undefined,
        })}
        onPick={choose}
      />

      {doNumber && (
        <section
          aria-label={t('registration.po_do_details')}
          className="rounded-lg border border-stone-200"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-2.5">
            <p className="flex items-center gap-2 text-sm">
              {code && (
                <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs font-semibold text-stone-700">
                  {code}
                </span>
              )}
              <span className="font-medium text-stone-900">{value?.transactionName}</span>
            </p>
            <p className="flex items-center gap-1 text-xs text-stone-500">
              <Lock className="size-3" />
              {t('registration.from_the_po_do_register')}
            </p>
          </div>
          <dl className="grid gap-x-8 gap-y-2.5 px-4 py-3 text-sm sm:grid-cols-2">
            {details.map(([label, text, detailCode, wide]) => (
              <div
                key={label}
                className={`grid gap-0.5 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-3 ${wide ? 'sm:col-span-2' : ''}`}
              >
                <dt className="text-xs text-stone-500 sm:text-sm">{label}</dt>
                <dd className="font-medium break-words text-stone-900">
                  {text || detailCode || '—'}
                  {text && detailCode && detailCode !== text && (
                    <span className="ml-2 text-xs font-normal text-stone-500">{detailCode}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {doNumber && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field
            label="PI/SI"
            hint={t('registration.from_the_do_change')}
            error={errors?.piNumber?.message}
          >
            <Input
              className="uppercase placeholder:normal-case"
              placeholder={t('registration.enter_the_pi_si_number')}
              {...register(`dos.${index}.piNumber`)}
            />
          </Field>
          <Field label={t('registration.mill_net_kg')} error={errors?.factoryNet?.message}>
            <DecimalInput
              form={form}
              name={`dos.${index}.factoryNet`}
              placeholder={t('registration.enter_the_mill_net')}
            />
          </Field>
        </div>
      )}

      {needsNote && (
        <div className="space-y-2 rounded-lg bg-amber-50 p-4 ring-1 ring-amber-200">
          <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
            <LoadingNoteField form={form} index={index} doNumber={doNumber} />
            <ToleranceField form={form} index={index} doNumber={doNumber} />
          </div>
          <p className="text-xs text-amber-800">
            {t('registration.transaction_type_must_carry', { code })}
          </p>
        </div>
      )}

      <Disclosure
        title={t('common.deduction')}
        summary={deduction ?? t('common.none')}
        defaultOpen={!!deduction}
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label={t('registration.deduction_kg')} error={errors?.deductionKg?.message}>
            <DecimalInput
              form={form}
              name={`dos.${index}.deductionKg`}
              placeholder={t('registration.enter_the_deduction_in_kg')}
            />
          </Field>
          <Field
            label={t('registration.deduction')}
            hint={t('registration.of_gross_less_tare_fill')}
            error={errors?.deductionPercent?.message}
          >
            <DecimalInput
              form={form}
              name={`dos.${index}.deductionPercent`}
              placeholder={t('registration.enter_the_deduction_in')}
            />
          </Field>
        </div>
      </Disclosure>

      <div className="flex justify-end">
        <Button type="button" variant="secondary" onClick={() => void done()}>
          {t('common.done')}
        </Button>
      </div>
    </div>
  )
}
