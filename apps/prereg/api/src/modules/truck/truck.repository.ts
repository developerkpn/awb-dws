import { randomInt } from 'node:crypto'
import { preregTruckCodeAlphabet } from '@awb/contracts'
import type { Prisma } from '../../generated/prisma/client'

const draw = () =>
  'PR-' +
  Array.from(
    { length: 8 },
    () => preregTruckCodeAlphabet[randomInt(preregTruckCodeAlphabet.length)],
  ).join('')

export default {
  /** A truck code that no JUL line, multi-DO trip or BEL line holds yet. */
  async freeCode(tx: Prisma.TransactionClient) {
    for (;;) {
      const code = draw()

      const taken =
        (await tx.julRegistration.count({
          where: { truckCode: code },
        })) +
        (await tx.julLine.count({
          where: { truckCode: code },
        })) +
        (await tx.belLine.count({
          where: { truckCode: code },
        }))

      if (!taken) return code
    }
  },
}
