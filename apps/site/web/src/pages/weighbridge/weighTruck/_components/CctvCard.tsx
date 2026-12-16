import { useState } from 'react'
import type { WeighingForm } from '@awb/contracts'
import { DetailCard } from '@/components/DetailPage'
import { Videocam, VideocamOff } from '@/ui/icons'
import type { CctvTileProps } from '@/types/weighbridge'

const SIDE_LABEL: Record<string, string> = {
  side_a: 'Side A',
  side_b: 'Side B',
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
            alt={`${weighbridge} ${side} live`}
            className="size-full object-contain"
            onError={() => setFailedUrl(camera.streamUrl)}
          />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 px-4 text-center text-white/60">
            <VideocamOff className="size-8" />
            <p className="text-sm font-medium text-white/80">
              {camera.streamUrl ? 'Stream not reachable' : 'No camera connected yet'}
            </p>
            <p className="text-xs">
              {camera.streamUrl
                ? 'Check the camera and its stream server.'
                : `Set the stream URL on the ${weighbridge} ${side} controller.`}
            </p>
          </div>
        )}
        <span className="absolute top-2 left-2 rounded-md bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
          {weighbridge} · {side}
        </span>
      </div>
      <figcaption className="mt-1.5 text-xs text-stone-500">
        {isTruckSide ? (
          <span className="font-medium text-brand-700">This truck enters here</span>
        ) : camera.side === 'side_a' ? (
          'Entry to weigh in'
        ) : (
          'Entry to weigh out'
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
        data.weighbridge ? `${data.weighbridge}, both sides of the scale` : 'No weighbridge'
      }
      icon={<Videocam className="size-4 text-stone-400" />}
      action={
        <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs text-stone-600">
          Automatic checks not running yet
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
            ? `No barrier controllers are set up for ${data.weighbridge}, so there are no cameras to show.`
            : 'This PC is not set up for a weighbridge, so there are no cameras to show.'}
        </p>
      )}
    </DetailCard>
  )
}
