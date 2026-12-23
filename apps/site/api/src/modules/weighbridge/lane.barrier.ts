import { barriersOf, loadControllers } from '../../config/controllers'
import { requestOpen } from '../../devices'
import type { GateCommandResult } from '../../types/controller'

/** Opens a weighbridge's barrier on one side; the result of the first barrier that took the command. */
export async function openSide(weighbridge: string, side: string): Promise<GateCommandResult> {
  const results = barriersOf(await loadControllers(), weighbridge, side).map((row) =>
    requestOpen(row.id),
  )

  return results.find((outcome) => outcome === 'sent') ?? results[0] ?? 'not_found'
}

/** Opens the barrier in front of a weighed truck; `needsHelp` when the command did not reach it. */
export async function openAhead(weighbridge: string, side: string) {
  const command = await openSide(weighbridge, side)
  const sent = command === 'sent'

  return {
    command,
    text: sent
      ? 'Palang keluar terbuka; silakan lanjut.'
      : 'Palang keluar belum terbuka. Hubungi petugas timbang.',
    needsHelp: !sent,
  }
}

/** Opens the barrier behind a truck that must back off, and what to tell the driver about it. */
export async function openBehind(weighbridge: string, side: string) {
  const sent = (await openSide(weighbridge, side)) === 'sent'

  return {
    text: sent
      ? 'Palang di belakang truk terbuka; mundur keluar dari timbangan.'
      : 'Palang di belakang truk belum terbuka. Hubungi petugas, atau security tap kartu lagi untuk mencoba membuka.',
    needsHelp: !sent,
  }
}
