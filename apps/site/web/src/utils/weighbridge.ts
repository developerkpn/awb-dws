/** A weight in kg with thousands separators: "12345.5" → 12,345.5 */
export function formatKg(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === '') return '—'

  const number = Number(value)

  return Number.isFinite(number)
    ? number.toLocaleString('en-US', { maximumFractionDigits: 3 })
    : String(value)
}

/** Today in the plant's local time, as the YYYY-MM-DD a report date takes. */
export function todayLocal() {
  const now = new Date()

  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}
