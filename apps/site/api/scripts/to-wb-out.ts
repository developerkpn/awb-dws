// Development only: moves weighed-in trucks past the TCS stages to wb_out, until TCS runs in this app.
// Usage: npm run dev:to-wb-out -w @awb/site-api -- GP0000001 [GP0000002 ...]
import { flowStageCodes } from '@awb/contracts'
import { env } from '../src/config/env'
import { prisma } from '../src/config/prisma'

const processStages = flowStageCodes.slice(
  flowStageCodes.indexOf('wb_in') + 1,
  flowStageCodes.indexOf('wb_out'),
)

async function main() {
  if (env.NODE_ENV !== 'development') throw new Error('Only for a development database')

  const numbers = process.argv.slice(2).map((number) => number.trim().toUpperCase())

  if (!numbers.length) throw new Error('Give one or more registration numbers, e.g. GP0000001')

  for (const number of numbers) {
    const moved = await prisma.registration.updateMany({
      where: {
        number,
        status: 'ACTIVE',
        stageCode: { in: processStages },
        weighing: { status: 'OPEN' },
      },
      data: { stageCode: 'wb_out' },
    })

    console.log(
      moved.count
        ? `${number}: moved to wb_out`
        : `${number}: not moved (it must be ACTIVE, weighed in, and in a TCS stage)`,
    )
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
