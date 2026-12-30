import { t } from '@awb/i18n'
import { useEffect } from 'react'
import { useWatch } from 'react-hook-form'
import { useDoQualities } from '@/hooks/registration'
import { Input } from '@/ui/Field'
import { RefreshCw } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import { asSentence } from '@/utils/registration'
import type { QualityListProps } from '@/types/registration'

/** WB.NET's QC tab: one set per truck, from the first DO's commodity QC list. Only the estate value is typed here. */
export function QualityList({ form, doNumber, label, ticket }: QualityListProps) {
  const name = 'qualities' as const
  const list = useDoQualities(doNumber)
  const items = list.data?.doNumber === doNumber ? list.data.items : undefined

  const rows =
    useWatch({
      control: form.control,
      name,
    }) ?? []

  const rowCodes = rows.map((row) => row.code).join()
  const errors = form.formState.errors.qualities
  const listError = errors?.message ?? errors?.root?.message

  // One form row per item, in the list's order. A row already there is kept, also when emptied by hand.
  useEffect(() => {
    if (!items) return

    const current = form.getValues(name) ?? []

    const next = items.map((item) => ({
      code: item.code,
      estateValue:
        (
          current.find((row) => row.code === item.code) ??
          ticket?.qualities.find((row) => row.code === item.code)
        )?.estateValue ?? '',
    }))

    if (JSON.stringify(next) !== JSON.stringify(current)) form.setValue(name, next)
  }, [form, items, name, rowCodes, ticket])

  return (
    <div className="space-y-3 rounded-lg border border-stone-200 p-4">
      <div>
        <h3 className="text-sm font-semibold text-stone-900">{t('registration.quality_qc')}</h3>
        <p className="mt-0.5 text-xs text-stone-500">
          {t('registration.one_set_per_truck', {
            label: label || doNumber,
          })}
        </p>
      </div>

      {listError && (
        <p role="alert" className="ui-field-error">
          {listError}
        </p>
      )}

      {list.isPending ? (
        <p className="text-sm text-stone-500">{t('registration.loading_the_qc_list')}</p>
      ) : list.isError ? (
        <p className="text-sm text-stone-700">
          {asSentence(getErrorMessage(list.error, t('registration.the_qc_list_could_not')))}{' '}
          <button
            type="button"
            className="inline-flex items-center gap-1 font-semibold text-stone-900 underline underline-offset-2 disabled:cursor-wait disabled:opacity-60"
            disabled={list.isFetching}
            onClick={() => void list.refetch()}
          >
            <RefreshCw className="size-3.5" />
            {t('common.try_again')}
          </button>
        </p>
      ) : !items?.length ? (
        <p className="text-sm text-stone-500">{t('registration.this_dos_commodity_has_no')}</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-stone-500">
              <th className="pr-3 pb-2 font-medium">{t('registration.qc_item')}</th>
              <th className="pr-3 pb-2 font-medium">{t('registration.sap_spec')}</th>
              <th className="w-32 pb-2 font-medium">{t('registration.estate_value')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200">
            {items.map((item, position) => {
              const error = errors?.[position]?.estateValue?.message

              return (
                <tr key={item.code} className="align-top">
                  <td className="py-2 pr-3">
                    <span className="font-medium text-stone-900">{item.code}</span>
                    <span className="block text-xs text-stone-500">{item.name}</span>
                  </td>
                  <td className="py-2 pr-3 pt-2.5 font-mono text-stone-700">
                    {item.sapSpecification ?? '—'}
                  </td>
                  <td className="py-2">
                    {rows[position]?.code === item.code && (
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={t('registration.estate_value_of', { code: item.code })}
                        placeholder={t('registration.enter_value')}
                        aria-invalid={!!error}
                        {...form.register(`${name}.${position}.estateValue`)}
                      />
                    )}
                    {error && (
                      <p role="alert" className="ui-field-error">
                        {error}
                      </p>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
