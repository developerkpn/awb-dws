import { t } from '@awb/i18n'
import { useState } from 'react'
import type { WeighingForm } from '@awb/contracts'
import { DetailCard } from '@/components/DetailPage'
import { Videocam, VideocamOff } from '@/ui/icons'
import type { CctvTileProps } from '@/types/weighbridge'

const SIDE_LABEL: Record<string, string> = {
  side_a: t('weighbridge.side_a'),
  side_b: t('weighbridge.side_b'),
}

function CctvTile({ weighbridge, camera, isTruckSide }: CctvTileProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const side = SIDE_LABEL[camera.side] ?? camera.side
  const live = camera.streamUrl && failedUrl !== camera.streamUrl

  return (
    <figure className="min-w-0">
      <div
        className={`relative aspect-video overflow-hidden rounded-xl bg-[#141414] ${
          isTruckSide ? 'ring-2 ring-brand-500' : ''
        }`}
      >
        {live ? (
          <img
            src={camera.streamUrl ?? undefined}
            alt={t('weighbridge.live_image_of', {
              weighbridge,
              side,
            })}
            className="size-full object-contain"
            onError={() => setFailedUrl(camera.streamUrl)}
          />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 px-4 text-center text-white/60">
            <VideocamOff className="size-8" />
            <p className="text-sm font-medium text-white/80">
              {camera.streamUrl
                ? t('weighbridge.stream_not_reachable')
                : t('weighbridge.no_camera_connected_yet')}
            </p>
            <p className="text-xs">
              {camera.streamUrl
                ? t('weighbridge.check_the_camera')
                : t('weighbridge.set_the_stream_url', {
                    weighbridge,
                    side,
                  })}
            </p>
          </div>
        )}
        <span className="absolute top-2 left-2 rounded-md bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
          {weighbridge} · {side}
        </span>
      </div>
      <figcaption className="mt-1.5 text-xs text-stone-500">
        {isTruckSide ? (
          <span className="font-medium text-brand-700">
            {t('weighbridge.this_truck_enters_here')}
          </span>
        ) : camera.side === 'side_a' ? (
          t('weighbridge.entry_to_weigh_in')
        ) : (
          t('weighbridge.entry_to_weigh_out')
        )}
      </figcaption>
    </figure>
  )
}

/** Live view of both barriers; the automatic checks (nobody on the scale, truck fully on it) come later. */
export function CctvCard({ data }: { data: WeighingForm }) {
  const truckSide = data.step === 'SECOND' ? 'side_b' : 'side_a'

  return (
    <DetailCard
      title="CCTV"
      description={
        data.weighbridge
          ? t('weighbridge.both_sides_of_the_scale', { weighbridge: data.weighbridge })
          : t('weighbridge.no_weighbridge')
      }
      icon={<Videocam className="size-4 text-stone-400" />}
      action={
        <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs text-stone-600">
          {t('weighbridge.automatic_checks_not_running_yet')}
        </span>
      }
    >
      {data.weighbridge && data.cameras.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {data.cameras.map((camera) => (
            <CctvTile
              key={camera.side}
              weighbridge={data.weighbridge ?? ''}
              camera={camera}
              isTruckSide={camera.side === truckSide}
            />
          ))}
        </div>
      ) : (
        <p className="text-sm text-stone-500">
          {data.weighbridge
            ? t('weighbridge.no_barrier_controllers_are_set', { weighbridge: data.weighbridge })
            : t('weighbridge.this_pc_is_not_set')}
        </p>
      )}
    </DetailCard>
  )
}
