import type { PreregTruckQuery } from '@awb/contracts'
import repository from './truck.repository'

export default {
  /** Trucks a plant may look up: only those bound for that plant. */
  async find(siteId: string, query: PreregTruckQuery) {
    const trucks = await repository.find(query)

    return {
      trucks: trucks.filter((truck) => truck.siteId === siteId),
    }
  },
}
