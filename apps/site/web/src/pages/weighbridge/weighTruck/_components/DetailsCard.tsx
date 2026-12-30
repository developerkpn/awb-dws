import { t } from '@awb/i18n'
import { useState, type ReactNode } from 'react'
import { useWatch } from 'react-hook-form'
import { Button } from '@/ui/Button'
import { Field, Input } from '@/ui/Field'
import { FileText, Pencil } from '@/ui/icons'
import type { WeighForm } from '@/types/weighbridge'
import { DetailCard } from '@/components/DetailPage'

const FIELDS = [
  'deliveryNote',
  'sealNumber',
  'additionalInfo',
  'ticketRemark',
  'reportRemark',
  'isDifferentEstate',
] as const

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium break-words text-stone-900">
        {children || <span className="font-normal text-stone-400">—</span>}
      </dd>
    </div>
  )
}

/** Filled at registration and rarely changed here, so it reads first and opens for editing on request. */
export function DetailsCard({ form }: { form: WeighForm }) {
  const { register, control, formState } = form
  const errors = formState.errors
  const [editing, setEditing] = useState(false)

  const [deliveryNote, sealNumber, additionalInfo, ticketRemark, reportRemark, isDifferentEstate] =
    useWatch({
      control,
      name: FIELDS,
    })

  const open = editing || FIELDS.some((name) => errors[name])
  const changed = FIELDS.some((name) => formState.dirtyFields[name])

  return (
    <DetailCard
      title={t('weighbridge.ticket_details')}
      icon={<FileText className="size-4 text-stone-400" />}
      action={
        <div className="flex items-center gap-3">
          {changed && (
            <span className="text-xs text-amber-700">
              {t('weighbridge.changed_saved_with_the_weight')}
            </span>
          )}
          <Button
            variant={open ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setEditing(!open)}
          >
            {!open && <Pencil className="size-4" />}
            {open ? t('common.done') : t('common.edit')}
          </Button>
        </div>
      }
    >
      {open ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t('common.delivery_note')} error={errors.deliveryNote?.message}>
            <Input autoFocus={editing} {...register('deliveryNote')} />
          </Field>
          <Field label={t('weighbridge.seal_no')} error={errors.sealNumber?.message}>
            <Input {...register('sealNumber')} />
          </Field>
          <Field label={t('common.additional_info')} error={errors.additionalInfo?.message}>
            <Input {...register('additionalInfo')} />
          </Field>
          <Field label={t('weighbridge.remark_for_ticket_2')} error={errors.ticketRemark?.message}>
            <Input {...register('ticketRemark')} />
          </Field>
          <Field label={t('weighbridge.remark_for_report_2')} error={errors.reportRemark?.message}>
            <Input {...register('reportRemark')} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2.5 text-sm text-stone-700">
            <input
              type="checkbox"
              className="size-4 accent-brand-600"
              {...register('isDifferentEstate')}
            />
            {t('weighbridge.estate_is_different')}
          </label>
        </div>
      ) : (
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
          <Item label={t('common.delivery_note')}>{deliveryNote}</Item>
          <Item label={t('weighbridge.seal_no')}>{sealNumber}</Item>
          <Item label={t('common.additional_info')}>{additionalInfo}</Item>
          <Item label={t('weighbridge.remark_for_ticket_2')}>{ticketRemark}</Item>
          <Item label={t('weighbridge.remark_for_report_2')}>{reportRemark}</Item>
          <Item label={t('weighbridge.estate_is_different')}>
            {isDifferentEstate ? (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-200">
                {t('common.yes')}
              </span>
            ) : (
              t('common.no')
            )}
          </Item>
        </dl>
      )}
    </DetailCard>
  )
}
