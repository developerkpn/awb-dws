import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Button } from '@awb/ui'
import { FileDownload, Printer } from '@/ui/icons'
import type { TruckPassProps } from '@/types/ui'

const QR_OPTIONS = {
  errorCorrectionLevel: 'M',
  margin: 2,
  width: 480,
} as const

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char] ?? char,
  )

/** The QR the driver shows at the plant; scanning it equals typing the code. */
export function TruckPass({ code, details }: TruckPassProps) {
  const [image, setImage] = useState<string | null>(null)

  useEffect(() => {
    let live = true

    void QRCode.toDataURL(code, QR_OPTIONS).then((url) => {
      if (live) setImage(url)
    })

    return () => {
      live = false
    }
  }, [code])

  const print = () => {
    const page = window.open('', '_blank', 'width=480,height=720')

    if (!page || !image) return

    const rows = details
      .map(
        ([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`,
      )
      .join('')

    page.document.write(
      `<!doctype html><title>${code}</title><style>body{font-family:sans-serif;text-align:center;margin:24px}img{width:280px}h1{font-family:monospace;letter-spacing:2px;margin:4px 0 16px}table{margin:auto;border-collapse:collapse;text-align:left;font-size:14px}th{color:#666;font-weight:normal;padding:3px 12px 3px 0}td{padding:3px 0}</style><img src="${image}" alt=""><h1>${code}</h1><table>${rows}</table>`,
    )

    page.document.close()
    page.addEventListener('load', () => page.print())
  }

  // A PNG with the code under the QR, ready to send to the driver.
  const download = async () => {
    const canvas = document.createElement('canvas')

    await QRCode.toCanvas(canvas, code, QR_OPTIONS)

    const sheet = document.createElement('canvas')
    const context = sheet.getContext('2d')

    if (!context) return

    sheet.width = canvas.width
    sheet.height = canvas.height + 80
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, sheet.width, sheet.height)
    context.drawImage(canvas, 0, 0)
    context.fillStyle = '#111111'
    context.font = 'bold 40px monospace'
    context.textAlign = 'center'
    context.fillText(code, sheet.width / 2, canvas.height + 50)

    const link = document.createElement('a')

    link.href = sheet.toDataURL('image/png')
    link.download = `${code}.png`
    link.click()
  }

  return (
    <div className="flex flex-wrap items-center gap-5 rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
      {image ? (
        <img
          src={image}
          alt={`QR code ${code}`}
          className="size-36 rounded-lg bg-white ring-1 ring-stone-200"
        />
      ) : (
        <div className="size-36 animate-pulse rounded-lg bg-white ring-1 ring-stone-200" />
      )}
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-xs font-medium text-emerald-800">Truck pass for the plant gate</p>
        <p className="font-mono text-2xl font-semibold tracking-wider text-stone-900">{code}</p>
        <p className="text-sm text-stone-600">
          Give this QR to the driver. At the plant the operator scans it or types the code, and the
          registration fills in.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" disabled={!image} onClick={print}>
            <Printer className="size-4" />
            Print
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void download()}>
            <FileDownload className="size-4" />
            Download
          </Button>
        </div>
      </div>
    </div>
  )
}
