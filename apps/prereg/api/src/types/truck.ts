import type { Prisma } from '../generated/prisma/client'

export const JUL_TRUCK_INCLUDE = {
  customer: {
    select: {
      username: true,
      name: true,
    },
  },
  lines: {
    include: {
      document: {
        include: { plant: true },
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} as const satisfies Prisma.JulRegistrationInclude

export const BEL_TRUCK_INCLUDE = {
  vendor: {
    select: {
      username: true,
      name: true,
    },
  },
  lines: {
    include: {
      document: {
        include: { plant: true },
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} as const satisfies Prisma.BelRegistrationInclude

export type JulTruckRow = Prisma.JulRegistrationGetPayload<{ include: typeof JUL_TRUCK_INCLUDE }>
export type BelTruckRow = Prisma.BelRegistrationGetPayload<{ include: typeof BEL_TRUCK_INCLUDE }>

export interface TruckGroup<Line> {
  code: string | null
  lines: Line[]
}
