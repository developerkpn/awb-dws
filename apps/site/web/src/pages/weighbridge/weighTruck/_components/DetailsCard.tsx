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
      title="Ticket details"
      icon={<FileText className="size-4 text-stone-400" />}
      action={
        <div className="flex items-center gap-3">
          {changed && (
            <span className="text-xs text-amber-700">Changed, saved with the weight</span>
          )}
          <Button
            variant={open ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setEditing(!open)}
          >
            {!open && <Pencil className="size-4" />}
            {open ? 'Done' : 'Edit'}
          </Button>
        </div>
      }
    >
      {open ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Delivery note" error={errors.deliveryNote?.message}>
            <Input autoFocus={editing} {...register('deliveryNote')} />
          </Field>
          <Field label="Seal No." error={errors.sealNumber?.message}>
            <Input {...register('sealNumber')} />
          </Field>
          <Field label="Additional info" error={errors.additionalInfo?.message}>
            <Input {...register('additionalInfo')} />
          </Field>
          <Field label="Remark for ticket" error={errors.ticketRemark?.message}>
            <Input {...register('ticketRemark')} />
          </Field>
          <Field label="Remark for report" error={errors.reportRemark?.message}>
            <Input {...register('reportRemark')} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2.5 text-sm text-stone-700">
            <input
              type="checkbox"
              className="size-4 accent-brand-600"
              {...register('isDifferentEstate')}
            />
            Estate is different
          </label>
        </div>
      ) : (
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
          <Item label="Delivery note">{deliveryNote}</Item>
          <Item label="Seal No.">{sealNumber}</Item>
          <Item label="Additional info">{additionalInfo}</Item>
          <Item label="Remark for ticket">{ticketRemark}</Item>
          <Item label="Remark for report">{reportRemark}</Item>
          <Item label="Estate is different">
            {isDifferentEstate ? (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-200">
                Yes
              </span>
            ) : (
              'No'
            )}
          </Item>
        </dl>
      )}
    </DetailCard>
  )
}
