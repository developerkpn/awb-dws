import { t } from '@awb/i18n'
import { useState } from 'react'
import { useFieldArray, useWatch } from 'react-hook-form'
import { Button } from '@/ui/Button'
import { Plus } from '@/ui/icons'
import { poDoLabel } from '@/utils/registration'
import type { LoadSectionProps } from '@/types/registration'
import { emptyDo, formatKg, sumDecimal } from './defaults'
import { DoCard } from './DoCard'
import { QualityList } from './QualityList'
import { Section } from './Section'

export function LoadSection({ form, ticket }: LoadSectionProps) {
  const dos = useFieldArray({
    control: form.control,
    name: 'dos',
  })

  const values =
    useWatch({
      control: form.control,
      name: 'dos',
    }) ?? []

  const [expanded, setExpanded] = useState<number | null>(null)
  const error = form.formState.errors.dos?.message ?? form.formState.errors.dos?.root?.message
  const selectedDos = values.filter((value) => value.doNumber?.trim())
  const total = sumDecimal(selectedDos.map((value) => value.factoryNet))
  const firstDo = values[0]?.doNumber?.trim() ?? ''
  const firstLabel = firstDo ? poDoLabel(firstDo, values[0]?.poNumber, values[0]?.poItem) : ''

  const add = () => {
    setExpanded(dos.fields.length)
    dos.append(emptyDo())
    form.clearErrors('dos')
  }

  const remove = (index: number) => {
    dos.remove(index)

    setExpanded((current) =>
      current === null || current === index ? null : current > index ? current - 1 : current,
    )
  }

  return (
    <Section
      id="load"
      step={3}
      title={t('common.load')}
      description={t('registration.the_pos_bel_or_dos')}
      invalid={!!form.formState.errors.dos || !!form.formState.errors.qualities}
      action={
        selectedDos.length > 0 ? (
          <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-700">
            {selectedDos.length} PO/DO
            {total > 0
              ? ` · ${t('registration.mill_net_of', {
                  kg: formatKg(total),
                })}`
              : ''}
          </span>
        ) : undefined
      }
    >
      <div className="space-y-3">
        {dos.fields.map((field, index) => (
          <DoCard
            key={field.id}
            form={form}
            index={index}
            ticket={ticket}
            expanded={expanded === index}
            onExpand={() => setExpanded(index)}
            onCollapse={() => setExpanded(null)}
            onRemove={() => remove(index)}
          />
        ))}

        {error && (
          <p role="alert" className="text-sm text-brand-700">
            {error}
          </p>
        )}

        <Button type="button" variant={dos.fields.length ? 'ghost' : 'secondary'} onClick={add}>
          <Plus className="size-4" />
          {dos.fields.length ? t('registration.add_another_po_do') : t('registration.add_po_do')}
        </Button>

        {firstDo ? (
          <QualityList form={form} doNumber={firstDo} label={firstLabel} ticket={ticket} />
        ) : (
          ticket &&
          ticket.qualities.length > 0 && (
            <div className="rounded-lg border border-stone-200 p-4">
              <h3 className="text-sm font-semibold text-stone-900">
                {t('registration.quality_qc_on_the_ticket')}
              </h3>
              <p className="mt-0.5 text-xs text-stone-500">{t('registration.add_the_po_do')}</p>
              <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
                {ticket.qualities.map((row) => (
                  <div key={row.code}>
                    <dt className="text-xs text-stone-500">{row.code}</dt>
                    <dd className="font-medium text-stone-900 tabular-nums">{row.estateValue}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )
        )}
      </div>
    </Section>
  )
}
