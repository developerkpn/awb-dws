import { t } from '@awb/i18n'
import { useWatch } from 'react-hook-form'
import { registrationCreateInput } from '@awb/contracts'
import { DETAIL_CARD } from '@/components/DetailPage'
import { useRegistrationSettings } from '@/hooks/registration'
import { Button } from '@/ui/Button'
import { CheckCircle, Save } from '@/ui/icons'
import type { SectionId, SummaryPanelProps, SummaryRow } from '@/types/registration'
import { formatKg, sumDecimal } from './defaults'

const scrollTo = (section: SectionId) =>
  document.getElementById(`section-${section}`)?.scrollIntoView({
    behavior: 'smooth',
    block: 'start',
  })

export function SummaryPanel({ form, submitted, isSaving, onSave, onCancel }: SummaryPanelProps) {
  const values = useWatch({ control: form.control })
  const queueMode = useRegistrationSettings().data?.queueTicket ?? 'off'

  const {
    plateNumber: plate,
    driverName: driver,
    licenseNumber: license,
    driverPhoto,
    cardNumber,
    queueTicketNumber: queueTicket,
    dos,
    hasOtherPartyWeight: hasOtherParty,
    otherPartyGross: gross,
    otherPartyTare: tare,
    otherPartyDeduction: deduction,
  } = values

  const validation = registrationCreateInput.safeParse(values)
  const invalidFields = new Set(validation.error?.issues.map((issue) => issue.path[0]))

  for (const field of Object.keys(form.formState.errors)) invalidFields.add(field)

  const selectedDos = (dos ?? []).filter((item) => item.doNumber?.trim())
  const doCount = selectedDos.length
  const loadComplete = doCount > 0 && !invalidFields.has('dos') && !invalidFields.has('qualities')

  const weightInvalid = [...invalidFields].some(
    (field) => typeof field === 'string' && field.startsWith('otherParty'),
  )

  const quantity = sumDecimal(selectedDos.map((item) => item.factoryNet))

  const net = (Number(gross) || 0) - (Number(tare) || 0) - (Number(deduction) || 0)

  const queueRow: SummaryRow[] =
    queueMode === 'off'
      ? []
      : [
          {
            section: 'card',
            label: t('registration.queue_ticket'),
            value:
              queueTicket?.trim().toUpperCase() ||
              (queueMode === 'required' ? t('registration.required') : t('common.optional')),
            state: invalidFields.has('queueTicketNumber')
              ? 'missing'
              : queueTicket?.trim()
                ? 'done'
                : queueMode === 'optional'
                  ? 'optional'
                  : 'missing',
            optional: queueMode === 'optional',
          },
        ]

  const rows: SummaryRow[] = [
    ...queueRow,
    {
      section: 'card',
      label: t('common.rfid_card'),
      value: cardNumber?.trim().toUpperCase() || t('registration.required'),
      state: cardNumber?.trim() && !invalidFields.has('cardNumber') ? 'done' : 'missing',
    },
    {
      section: 'truck',
      label: t('registration.truck_plate'),
      value: plate?.toUpperCase() || t('registration.required'),
      state: plate?.trim() && !invalidFields.has('plateNumber') ? 'done' : 'missing',
    },
    {
      section: 'truck',
      label: t('common.driver'),
      value: driver || license || t('registration.required'),
      state:
        license?.trim() && !invalidFields.has('licenseNumber') && !invalidFields.has('driverName')
          ? 'done'
          : 'missing',
    },
    {
      section: 'truck',
      label: t('common.driver_photo'),
      value: driverPhoto ? t('registration.taken') : t('registration.required'),
      state: driverPhoto && !invalidFields.has('driverPhoto') ? 'done' : 'missing',
    },
    {
      section: 'load',
      label: t('common.load'),
      value: doCount
        ? [
            `${doCount} PO/DO`,
            quantity > 0 &&
              t('registration.mill_net_of', {
                kg: formatKg(quantity),
              }),
            !loadComplete && t('registration.incomplete'),
          ]
            .filter(Boolean)
            .join(' · ')
        : t('registration.at_least_1_po_do'),
      state: loadComplete ? 'done' : 'missing',
    },
    {
      section: 'otherParty',
      label: t('registration.origin_wb_ticket'),
      value:
        hasOtherParty === undefined
          ? t('registration.not_answered')
          : hasOtherParty
            ? weightInvalid
              ? t('registration.yes_check_ticket_details')
              : t('registration.yes_net_kg', {
                  net: formatKg(net),
                })
            : t('common.none'),
      state:
        hasOtherParty === undefined ||
        invalidFields.has('hasOtherPartyWeight') ||
        (hasOtherParty && weightInvalid)
          ? 'missing'
          : 'done',
    },
  ]

  const required = rows.filter((row) => !row.optional)
  const done = required.filter((row) => row.state === 'done').length

  return (
    <aside
      aria-label={t('registration.registration_summary')}
      className={`space-y-5 p-5 ${DETAIL_CARD}`}
    >
      <div>
        <h2 className="text-base font-semibold text-stone-900">{t('common.summary')}</h2>
        <p className="mt-0.5 text-sm text-stone-500">
          {t('registration.of_required_items_complete', {
            done,
            count: required.length,
          })}
        </p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stone-100">
          <div
            className="h-full rounded-full bg-emerald-500 transition-[width]"
            style={{ width: `${(done / required.length) * 100}%` }}
          />
        </div>
      </div>

      <ul className="space-y-1">
        {rows.map((row) => (
          <li key={row.label}>
            <button
              type="button"
              onClick={() => scrollTo(row.section)}
              className="flex w-full items-start gap-3 rounded-lg px-2 py-2 text-left hover:bg-stone-50"
            >
              {row.state === 'done' ? (
                <CheckCircle className="mt-0.5 size-4.5 text-emerald-600" />
              ) : (
                <span
                  aria-hidden="true"
                  className={`mt-0.5 size-4.5 shrink-0 rounded-full border-2 ${
                    row.state === 'missing' && submitted ? 'border-brand-600' : 'border-stone-300'
                  }`}
                />
              )}
              <span className="min-w-0">
                <span className="block text-sm font-medium text-stone-800">{row.label}</span>
                <span
                  className={`block truncate text-xs ${
                    row.state === 'missing' && submitted ? 'text-brand-700' : 'text-stone-500'
                  }`}
                >
                  {row.value}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      <div className="space-y-2">
        <Button className="w-full" isLoading={isSaving} onClick={onSave}>
          <Save className="size-4" />
          {t('registration.save_registration')}
        </Button>
        <Button className="w-full" variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <p className="text-center text-xs text-stone-500">
          {t('registration.the_registration_number_is_assigned')}
        </p>
      </div>
    </aside>
  )
}
