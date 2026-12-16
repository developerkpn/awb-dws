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
