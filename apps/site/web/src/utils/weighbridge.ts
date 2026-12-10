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

const WEIGHBRIDGE_KEY = 'awb.weighbridge'

/** The weighbridge this PC weighs on, as picked last time; the only one when the plant has one. */
export function rememberedWeighbridge(options: string[]) {
  const saved = localStorage.getItem(WEIGHBRIDGE_KEY)

  if (saved && options.includes(saved)) return saved

  return options.length === 1 ? (options[0] ?? '') : ''
}

export function rememberWeighbridge(code: string) {
  localStorage.setItem(WEIGHBRIDGE_KEY, code)
}
