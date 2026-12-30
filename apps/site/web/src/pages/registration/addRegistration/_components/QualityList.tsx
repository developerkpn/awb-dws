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
        <h3 className="text-sm font-semibold text-stone-900">Quality (QC)</h3>
        <p className="mt-0.5 text-xs text-stone-500">
          One set per truck, from the QC list of the first PO/DO ({label || doNumber}). Type the
          estate&apos;s values from the driver&apos;s papers; the mill values are filled in at
          weigh-out.
        </p>
      </div>

      {listError && (
        <p role="alert" className="ui-field-error">
          {listError}
        </p>
      )}

      {list.isPending ? (
        <p className="text-sm text-stone-500">Loading the QC list…</p>
      ) : list.isError ? (
        <p className="text-sm text-stone-700">
          {asSentence(getErrorMessage(list.error, 'The QC list could not be loaded'))}{' '}
          <button
            type="button"
            className="inline-flex items-center gap-1 font-semibold text-stone-900 underline underline-offset-2 disabled:cursor-wait disabled:opacity-60"
            disabled={list.isFetching}
            onClick={() => void list.refetch()}
          >
            <RefreshCw className="size-3.5" />
            Try again
          </button>
        </p>
      ) : !items?.length ? (
        <p className="text-sm text-stone-500">
          This DO&apos;s commodity has no QC items in the commodity master.
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-stone-500">
              <th className="pr-3 pb-2 font-medium">QC item</th>
              <th className="pr-3 pb-2 font-medium">SAP spec</th>
              <th className="w-32 pb-2 font-medium">Estate value</th>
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
                        aria-label={`Estate value of ${item.code}`}
                        placeholder="Enter value"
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
