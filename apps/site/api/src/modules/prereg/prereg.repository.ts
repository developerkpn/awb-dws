import { z } from 'zod'
import { CustomError } from '@awb/server-core'
import { preregTruck, type PreregTruck, type PreregTruckQuery } from '@awb/contracts'
import { env } from '../../config/env'
import { prisma } from '../../config/prisma'

const hoResponse = z.object({
  success: z.literal(true),
  data: z.object({
    trucks: z.array(preregTruck).max(100),
  }),
})

const parse = (rows: { payload: string }[]) =>
  rows.map((row) => preregTruck.parse(JSON.parse(row.payload)))

export default {
  /** Trucks the HO outbox already delivered to this plant. */
  async local(query: PreregTruckQuery): Promise<PreregTruck[]> {
    return parse(
      await prisma.preregTruck.findMany({
        where: query.code ? { truckCode: query.code } : { registrationNumber: query.number },
        orderBy: { truckCode: 'asc' },
        select: { payload: true },
      }),
    )
  },

  async status(code: string) {
    const row = await prisma.preregTruck.findUnique({
      where: { truckCode: code },
      select: { status: true },
    })

    return row?.status ?? null
  },

  /** Asks HO directly, for a truck whose outbox event has not arrived yet. */
  async fromHo(query: PreregTruckQuery): Promise<PreregTruck[]> {
    const url = new URL('/api/internal/prereg/trucks', env.PREREG_API_URL)

    if (query.code) url.searchParams.set('code', query.code)

    if (query.number) url.searchParams.set('number', query.number)

    url.searchParams.set('siteId', env.SITE_ID)

    let response: Response

    try {
      response = await fetch(url.toString(), {
        headers: { 'x-service-key': env.INTERNAL_SERVICE_KEY },
        signal: AbortSignal.timeout(env.SYNC_REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new CustomError('HO cannot be reached to look up this prereg code; try again', 502)
    }

    const body = response.ok ? hoResponse.safeParse(await response.json().catch(() => null)) : null

    if (!body?.success)
      throw new CustomError('HO could not look up this prereg code; try again', 502)

    return body.data.data.trucks
  },
}
