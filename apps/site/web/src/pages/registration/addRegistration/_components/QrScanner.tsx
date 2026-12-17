import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { Button } from '@/ui/Button'
import { Modal } from '@/ui/Modal'
import { cameraErrorMessage, canOpenCamera } from '@/utils/photo'
import type { QrScannerProps } from '@/types/registration'

const SCAN_EVERY_MS = 150
const SCAN_SIDE = 640

/** Reads a QR from the console's camera; works where the browser has no built-in QR reader. */
export function QrScanner({ onScan, onClose }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [supported] = useState(canOpenCamera)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const scanned = useRef(onScan)

  scanned.current = onScan

  useEffect(() => {
    if (!supported) return

    let stream: MediaStream | null = null
    let timer: number | undefined
    let cancelled = false
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })

    const scan = () => {
      const video = videoRef.current

      if (cancelled || !context || !video?.videoWidth) return

      const scale = Math.min(1, SCAN_SIDE / Math.max(video.videoWidth, video.videoHeight))

      canvas.width = Math.round(video.videoWidth * scale)
      canvas.height = Math.round(video.videoHeight * scale)
      context.drawImage(video, 0, 0, canvas.width, canvas.height)

      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      const found = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' })
      const text = found?.data.trim()

      if (!text) return

      cancelled = true
      window.clearInterval(timer)
      scanned.current(text)
    }

    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: { ideal: 'environment' },
        },
      })
      .then((media) => {
        if (cancelled) return media.getTracks().forEach((track) => track.stop())

        stream = media

        if (videoRef.current) videoRef.current.srcObject = media

        timer = window.setInterval(scan, SCAN_EVERY_MS)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(cameraErrorMessage(err))
      })

    return () => {
      cancelled = true
      window.clearInterval(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [supported])

  const message = supported
    ? error
    : 'The camera only opens when the console is served over HTTPS. Use the QR scanner or type the code.'

  return (
    <Modal title="Scan the driver's QR" size="lg" onClose={onClose}>
      <div className="space-y-4">
        {message ? (
          <p role="alert" className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">
            {message}
          </p>
        ) : (
          <>
            <div className="relative aspect-video overflow-hidden rounded-xl bg-stone-900">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onPlaying={() => setReady(true)}
                className="size-full object-cover"
              />
              {ready ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="aspect-square h-3/5 rounded-2xl ring-4 ring-white/80 ring-offset-0" />
                </div>
              ) : (
                <p className="absolute inset-0 flex items-center justify-center text-sm text-stone-300">
                  Opening the camera…
                </p>
              )}
            </div>
            <p className="text-sm text-stone-600">
              Hold the QR inside the frame. The form fills in as soon as the code is read.
            </p>
          </>
        )}
        <div className="flex justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  )
}
