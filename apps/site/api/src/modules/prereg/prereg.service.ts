import type { PreregTruckQuery } from '@awb/contracts'
import repository from './prereg.repository'

export default {
  /** The plant's own copy first; HO only when the outbox has not delivered the truck yet. */
  async find(query: PreregTruckQuery) {
    const local = await repository.local(query)

    if (local.length) return local

    return repository.fromHo(query)
  },
}
