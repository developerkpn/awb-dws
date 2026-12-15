import { prisma } from '../../config/prisma'
import { Prisma } from '../../generated/prisma/client'
import type { TransactionMeta, WeighingDateQuery } from '../../types/report'

/** Exact decimal arithmetic for weights, so services need not import the database client. */
export const Decimal = Prisma.Decimal

export const REPORT_REGISTRATION_INCLUDE = {
  createdBy: {
    select: { name: true },
  },
  revisedBy: {
    select: { name: true },
  },
  destinations: {
    orderBy: { lineNumber: 'asc' },
  },
  dos: {
    include: {
      deductions: {
        orderBy: { lineNumber: 'asc' },
      },
      qualities: {
        orderBy: { lineNumber: 'asc' },
      },
    },
    orderBy: { lineNumber: 'asc' },
  },
} as const

export const REPORT_WEIGHING_INCLUDE = {
  registration: {
    include: REPORT_REGISTRATION_INCLUDE,
  },
} as const

function formatDocItem(doc: string | null, item: string | null) {
  const number = doc?.trim()

  if (!number) return null

  const itemNumber = item?.trim()

  return itemNumber ? `${number}/${itemNumber}` : number
}

export default {
  /** Weighings of the period, without cancelled registrations; open ones only when asked. */
  findWeighings(query: WeighingDateQuery) {
    return prisma.weighing.findMany({
      where: {
        ...(query.from || query.to
          ? {
              reportDate: {
                ...(query.from ? { gte: query.from } : {}),
                ...(query.to ? { lte: query.to } : {}),
              },
            }
          : {}),
        status: query.includeOpen
          ? {
              in: ['OPEN', 'COMPLETED'],
            }
          : 'COMPLETED',
        registration: {
          status: { not: 'CANCELLED' },
        },
      },
      include: REPORT_WEIGHING_INCLUDE,
      orderBy: [{ reportDate: 'asc' }, { firstWeighedAt: 'asc' }, { number: 'asc' }],
      ...(query.take ? { take: query.take } : {}),
    })
  },
  /** Non-cancelled registrations that have not completed 1st weigh yet. */
  findRegistrationsWithoutWeighing(query: WeighingDateQuery) {
    return prisma.registration.findMany({
      where: {
        status: { not: 'CANCELLED' },
        weighing: null,
        ...(query.from && query.toEnd
          ? {
              registeredAt: {
                gte: query.from,
                lt: query.toEnd,
              },
            }
          : {}),
      },
      include: REPORT_REGISTRATION_INCLUDE,
      orderBy: [{ registeredAt: 'asc' }, { number: 'asc' }],
      ...(query.take ? { take: query.take } : {}),
    })
  },
  /** Distinct non-empty Q.Standard values recorded on registration DOs for lookup. */
  async qStandardOptions(search?: string) {
    const trimmed = search?.trim()

    const rows = await prisma.registrationDo.findMany({
      where: {
        qStandard: {
          not: null,
          ...(trimmed ? { contains: trimmed } : {}),
        },
        registration: {
          status: { not: 'CANCELLED' },
        },
      },
      distinct: ['qStandard'],
      select: { qStandard: true },
      orderBy: { qStandard: 'asc' },
      take: 50,
    })

    return rows.map((row) => row.qStandard?.trim() ?? '').filter(Boolean)
  },
  /** Name and direction (I = receiving, O = issuing) per transaction code, from the SAP master. */
  async transactionTypes() {
    const rows = await prisma.transactionType.findMany({
      where: {
        isActive: true,
        source: 'SAP',
      },
      select: {
        code: true,
        name: true,
        direction: true,
        isReturn: true,
      },
    })

    return new Map<string, TransactionMeta>(
      rows.map((row) => [
        row.code.trim().toUpperCase(),
        {
          name: row.name,
          direction: row.direction === 'I' || row.direction === 'O' ? row.direction : null,
          isReturn: row.isReturn,
        },
      ]),
    )
  },
  /** Contract quantity (Party), PO/SO and STO number per DO number from mst_contract. */
  async contractParties(doNumbers: string[]) {
    if (!doNumbers.length) {
      return new Map<
        string,
        {
          quantityKg: Prisma.Decimal | null
          poNumber: string | null
          soNumber: string | null
          stoNumber: string | null
        }
      >()
    }

    const rows = await prisma.contract.findMany({
      where: {
        doNumber: { in: doNumbers },
        isActive: true,
      },
      select: {
        doNumber: true,
        quantityKg: true,
        poNumber: true,
        poItem: true,
        soNumber: true,
        soItem: true,
        stoNumber: true,
      },
    })

    const map = new Map<
      string,
      {
        quantityKg: Prisma.Decimal | null
        poNumber: string | null
        soNumber: string | null
        stoNumber: string | null
      }
    >()

    for (const row of rows) {
      map.set(row.doNumber.trim().toUpperCase(), {
        quantityKg: row.quantityKg,
        poNumber: formatDocItem(row.poNumber, row.poItem),
        soNumber: formatDocItem(row.soNumber, row.soItem),
        stoNumber: row.stoNumber?.trim() || null,
      })
    }

    return map
  },
  /** Normalized plate numbers whose truck master record uses yellow plates ('K'). */
  async yellowPlateSet(plateNumbers: string[]) {
    if (!plateNumbers.length) return new Set<string>()

    const rows = await prisma.vehicle.findMany({
      where: {
        isActive: true,
        plateNumber: { in: plateNumbers },
        plateType: 'K',
      },
      select: { plateNumber: true },
    })

    return new Set(rows.map((row) => row.plateNumber.trim().toUpperCase()))
  },
  /** Total completed net kg per DO number (for Weighted In / Sisa Partai). */
  async completedNetByDo(doNumbers: string[], dateFilter?: { lt?: Date; lte?: Date }) {
    if (!doNumbers.length) return new Map<string, Prisma.Decimal>()

    const rows = await prisma.registrationDo.findMany({
      where: {
        doNumber: { in: doNumbers },
        registration: {
          status: { not: 'CANCELLED' },
          weighing: {
            is: {
              status: 'COMPLETED',
              ...(dateFilter ? { reportDate: dateFilter } : {}),
            },
          },
        },
      },
      select: {
        doNumber: true,
        factoryNet: true,
        registration: {
          select: {
            dos: {
              select: { id: true },
            },
            weighing: {
              select: { netKg: true },
            },
          },
        },
      },
    })

    const map = new Map<string, Prisma.Decimal>()
    const zero = new Decimal(0)

    for (const row of rows) {
      const key = row.doNumber.trim().toUpperCase()
      const single = row.registration.dos.length === 1
      const net = (single ? row.registration.weighing?.netKg : null) ?? row.factoryNet

      if (net) map.set(key, (map.get(key) ?? zero).plus(net))
    }

    return map
  },
  /** Contracts (DO register) within the DO number range for Outstanding DO report. */
  findContractsForOutstanding(query: {
    doNumberFrom: string
    doNumberTo: string
    showClosedDo: boolean
  }) {
    return prisma.contract.findMany({
      where: {
        isActive: true,
        doNumber: {
          gte: query.doNumberFrom,
          lte: query.doNumberTo,
        },
        ...(query.showClosedDo ? {} : { isClosed: false }),
      },
      orderBy: [{ doNumber: 'asc' }],
    })
  },
  /** Contracts (DO register) for the Outstanding DO lookup modal. */
  findContractsForOutstandingLookup(query: { showClosedDo: boolean; search?: string }) {
    const search = query.search?.trim()

    return prisma.contract.findMany({
      where: {
        isActive: true,
        ...(query.showClosedDo ? {} : { isClosed: false }),
        ...(search
          ? {
              OR: [
                {
                  doNumber: { contains: search },
                },
                {
                  contractNumber: { contains: search },
                },
                {
                  relationCode: { contains: search },
                },
              ],
            }
          : {}),
      },
      orderBy: [{ doNumber: 'asc' }],
    })
  },
  /** Completed registration DO lines up to currentDate for Outstanding DO aggregation. */
  findWeighingsUpToDate(doNumbers: string[], currentDate: Date) {
    if (!doNumbers.length) return Promise.resolve([])

    return prisma.registrationDo.findMany({
      where: {
        doNumber: { in: doNumbers },
        registration: {
          status: { not: 'CANCELLED' },
          weighing: {
            is: {
              status: 'COMPLETED',
              reportDate: { lte: currentDate },
            },
          },
        },
      },
      select: {
        doNumber: true,
        transactionCode: true,
        stoNumber: true,
        factoryNet: true,
        otherPartyNet: true,
        registration: {
          select: {
            otherPartyNet: true,
            gunnyCount: true,
            copraCount: true,
            dos: {
              select: { id: true },
            },
            weighing: {
              select: {
                reportDate: true,
                netKg: true,
              },
            },
          },
        },
      },
    })
  },
  /** Relation names and commodity names/units for Outstanding DO display. */
  async findRelationsAndCommodities(relationCodes: string[], commodityCodes: string[]) {
    const [relationRows, commodityRows] = await Promise.all([
      relationCodes.length
        ? prisma.relation.findMany({
            where: {
              code: { in: relationCodes },
              isActive: true,
            },
            select: {
              code: true,
              name: true,
            },
          })
        : Promise.resolve([]),
      commodityCodes.length
        ? prisma.commodity.findMany({
            where: {
              code: { in: commodityCodes },
              isActive: true,
            },
            select: {
              code: true,
              name: true,
              unit: true,
            },
          })
        : Promise.resolve([]),
    ])

    const relations = new Map<string, string>(
      relationRows.map((r) => [r.code.trim().toUpperCase(), r.name]),
    )

    const commodities = new Map<string, { name: string; unit: string | null }>(
      commodityRows.map((c) => [
        c.code.trim().toUpperCase(),
        {
          name: c.name,
          unit: c.unit,
        },
      ]),
    )

    return {
      relations,
      commodities,
    }
  },
  async blacklistedDrivers() {
    try {
      return await prisma.driver.findMany({
        where: {
          isActive: true,
          isBlacklisted: true,
        },
        orderBy: [{ name: 'asc' }, { licenseNumber: 'asc' }],
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2022') {
        const rows = await prisma.driver.findMany({
          where: {
            isActive: true,
            isBlacklisted: true,
          },
          select: {
            licenseNumber: true,
            name: true,
            address: true,
            birthPlace: true,
            birthDate: true,
            truckNumber: true,
            updatedAt: true,
          },
          orderBy: [{ name: 'asc' }, { licenseNumber: 'asc' }],
        })

        return rows.map((row) => ({
          ...row,
          blacklistReason: null,
          blacklistedAt: null,
        }))
      }

      throw error
    }
  },
}
