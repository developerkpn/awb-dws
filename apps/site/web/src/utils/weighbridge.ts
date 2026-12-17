import type { WeighingDoLine } from '@awb/contracts'

/** A weight in kg with thousands separators: "12345.5" → 12,345.5 */
export function formatKg(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === '') return '—'

  const number = Number(value)

  return Number.isFinite(number)
    ? number.toLocaleString('en-US', { maximumFractionDigits: 3 })
    : String(value)
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Prints only the ticket text, from a hidden frame. The weighbridge PC runs Chrome with --kiosk-printing,
 * so it goes straight to the DM-76H; elsewhere the browser's print dialog opens (Save as PDF works there).
 */
export function printTicketText(text: string) {
  const frame = document.createElement('iframe')

  frame.style.position = 'fixed'
  frame.style.width = '0'
  frame.style.height = '0'
  frame.style.border = '0'
  document.body.appendChild(frame)

  const page = frame.contentWindow
  const doc = page?.document

  if (!page || !doc) {
    frame.remove()

    return
  }

  doc.open()

  doc.write(
    `<!doctype html><html><head><title>Ticket</title><style>@page{margin:0}body{margin:0}pre{margin:0;font:12px/1.25 "Courier New",monospace}</style></head><body><pre>${escapeHtml(text)}</pre></body></html>`,
  )

  doc.close()
  page.addEventListener('afterprint', () => frame.remove())
  page.focus()
  page.print()
}

export function downloadText(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')

  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

const deductionOn = (line: WeighingDoLine, receivedKg: number) =>
  Number(line.deductionKg) + (receivedKg * Number(line.deductionPercent)) / 100

/**
 * Deduction and NET of a weigh-out as the server computes them. One DO takes all of gross less tare
 * and its limit applies to the net; several DOs are filled in order and each deducts from its share.
 */
export function weighOutTotals(dos: WeighingDoLine[], receivedKg: number) {
  const [only] = dos

  if (dos.length <= 1) {
    const deduction = only ? deductionOn(only, receivedKg) : 0
    const total = receivedKg - deduction
    const limit = only?.limitKg == null ? null : Number(only.limitKg)

    return {
      deduction,
      total,
      over: limit !== null && total > limit ? limit : null,
    }
  }

  let rest = receivedKg

  const take = (room: number | null) => {
    const taken = room === null ? rest : Math.min(rest, Math.max(room, 0))

    rest -= taken

    return taken
  }

  // Plans first in DO order, then each DO's tolerance in the same order.
  const plans = dos.map((line) => {
    const limit = line.limitKg === null ? null : Number(line.limitKg)
    const plan = line.loadingNotePlannedKg === null ? limit : Number(line.loadingNotePlannedKg)

    return {
      plan,
      tolerance: limit === null || plan === null ? 0 : limit - plan,
    }
  })

  const shares = plans.map(({ plan }) => take(plan))

  plans.forEach(({ tolerance }, index) => {
    shares[index] = (shares[index] ?? 0) + take(tolerance)
  })

  const deductions = shares.map((share, index) => {
    const line = dos[index]

    return share > 0 && line ? deductionOn(line, share) : 0
  })

  const deduction = deductions.reduce((sum, value) => sum + value, 0)
  const total = receivedKg - deduction

  return {
    deduction,
    total,
    over: rest > 0 ? total - rest : null,
  }
}
