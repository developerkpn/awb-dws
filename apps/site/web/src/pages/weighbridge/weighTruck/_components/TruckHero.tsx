import { t } from '@awb/i18n'
import { useState } from 'react'
import type { WeighingForm } from '@awb/contracts'
import { driverPhotoUrl } from '@/hooks/registration'
import { Building, Contactless, Profile, Tanker } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { formatKg } from '@/utils/weighbridge'
import { DETAIL_CARD, DetailInfo } from '@/components/DetailPage'
import { formatTimestamp } from '@/utils/date'

const STEP_LABEL = {
  FIRST: t('weighbridge.weigh_in_1st_weight'),
  SECOND: t('weighbridge.weigh_out_2nd_weight'),
} as const

/** What the operator checks first against the truck on the scale: gatepass, plate, card and driver. */
export function TruckHero({ data }: { data: WeighingForm }) {
  const [photoOpen, setPhotoOpen] = useState(false)
  const [first, ...rest] = data.dos
  const driver = data.driverName || t('common.the_driver')

  return (
    <section className={`overflow-hidden ${DETAIL_CARD}`}>
      <div className="flex items-start gap-5 p-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <p className="flex flex-wrap items-center gap-2 text-xs font-medium">
              <span className="rounded-full bg-brand-50 px-2.5 py-1 text-brand-700 ring-1 ring-brand-200">
                {STEP_LABEL[data.step]}
              </span>
              <span className="rounded-full bg-stone-100 px-2.5 py-1 text-stone-700">
                {t('weighbridge.weighing_type', {
                  type: data.weighingType === 'NX' ? '4X' : data.weighingType,
                })}
              </span>
            </p>
            <p className="flex items-baseline gap-2 whitespace-nowrap">
              <span className="text-xs font-medium tracking-wide text-stone-500 uppercase">
                {t('weighbridge.registered')}
              </span>
              <span className="text-lg font-semibold text-stone-900 tabular-nums">
                {formatTimestamp(data.registeredAt)}
              </span>
            </p>
          </div>
          <div className="mt-4 flex flex-wrap items-start gap-x-10 gap-y-4">
            <div>
              <p className="text-xs font-medium tracking-wide text-stone-500 uppercase">
                {t('weighbridge.gatepass_no')}
              </p>
              <p className="mt-1 font-mono text-4xl leading-none font-bold tracking-tight text-stone-900">
                {data.registrationNumber}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium tracking-wide text-stone-500 uppercase">
                {t('common.plate')}
              </p>
              <p className="mt-1 inline-flex rounded-lg border-2 border-stone-900 px-3 py-1 text-3xl leading-none font-bold tracking-wider whitespace-nowrap text-stone-900">
                {data.plateNumber}
              </p>
            </div>
          </div>
        </div>
        {data.hasDriverPhoto && (
          <button
            type="button"
            onClick={() => setPhotoOpen(true)}
            title={t('weighbridge.show_the_driver_photo')}
            className="shrink-0 overflow-hidden rounded-xl bg-stone-100 ring-1 ring-stone-200 hover:ring-2 hover:ring-brand-500"
          >
            <img
              src={driverPhotoUrl(data.registrationId)}
              alt={t('weighbridge.photo_of', { driver })}
              className="size-24 object-cover"
            />
          </button>
        )}
      </div>

      <dl className="grid gap-x-6 gap-y-3 border-t border-stone-100 px-5 py-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.1fr)_minmax(0,0.7fr)_minmax(0,1.8fr)]">
        <DetailInfo
          label={t('weighbridge.card_no')}
          value={data.cardNumber}
          mono
          icon={<Contactless className="size-4 text-stone-400" />}
        />
        <DetailInfo
          label={t('common.driver')}
          value={data.driverName}
          sub={data.licenseNumber && `SIM ${data.licenseNumber}`}
          icon={<Profile className="size-4 text-stone-400" />}
        />
        <DetailInfo
          label={t('weighbridge.tanker_no')}
          value={data.tankerNumber}
          icon={<Tanker className="size-4 text-stone-400" />}
        />
        <DetailInfo
          label={t('common.transporter')}
          value={data.transporterName || data.transporterCode}
          sub={data.transporterName ? data.transporterCode : null}
          icon={<Building className="size-4 text-stone-400" />}
        />
      </dl>

      {first && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-stone-100 bg-stone-50 px-5 py-3 text-sm">
          <span className="rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-stone-700 ring-1 ring-stone-200">
            {first.transactionCode}
          </span>
          <span className="font-medium text-stone-900">
            {first.commodityName || first.commodityCode || t('common.no_commodity')}
          </span>
          <span className="text-stone-300">·</span>
          <span className="font-mono text-xs text-stone-600">{first.doNumber}</span>
          {first.relationName && (
            <>
              <span className="text-stone-300">·</span>
              <span className="text-stone-600">{first.relationName}</span>
            </>
          )}
          {rest.length > 0 && <span className="text-stone-500">+{rest.length} DO</span>}
          {first.outstandingKg !== null && (
            <span className="ml-auto text-stone-500">
              {t('weighbridge.left_on_do')}{' '}
              <span className="font-semibold text-stone-900 tabular-nums">
                {formatKg(first.outstandingKg)} kg
              </span>
            </span>
          )}
        </div>
      )}

      {photoOpen && (
        <Modal
          title={data.driverName || t('common.driver_photo')}
          onClose={() => setPhotoOpen(false)}
        >
          <img
            src={driverPhotoUrl(data.registrationId)}
            alt={t('weighbridge.photo_of', { driver })}
            className="w-full rounded-xl bg-stone-100"
          />
          <p className="mt-3 text-sm text-stone-500">
            {data.plateNumber} · {data.registrationNumber}
            {data.licenseNumber && ` · SIM ${data.licenseNumber}`}
          </p>
        </Modal>
      )}
    </section>
  )
}
