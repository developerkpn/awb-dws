import { randomInt, randomUUID } from 'node:crypto'
import {
  preregTruckCodeAlphabet,
  preregTruckEvent,
  type PreregTruck,
  type PreregTruckEvent,
  type PreregTruckLine,
  type PreregTruckQuery,
} from '@awb/contracts'
import { prisma } from '../../config/prisma'
import type { Prisma } from '../../generated/prisma/client'
import { quantity, quantityText } from '../../lib/quantity'
import { belPoSnapshot, documentSnapshot } from '../sap/sap.schema'
import {
  BEL_TRUCK_INCLUDE,
  JUL_TRUCK_INCLUDE,
  type BelTruckRow,
  type JulTruckRow,
  type TruckGroup,
} from '../../types/truck'

const EVENT = 'prereg_truck.changed'
const JUL_ENDED = ['CANCELLED', 'EXPIRED', 'SAP_FAILED']
const BEL_ENDED = ['CANCELLED', 'REJECTED', 'EXPIRED']

const draw = () =>
  'PR-' +
  Array.from(
    { length: 8 },
    () => preregTruckCodeAlphabet[randomInt(preregTruckCodeAlphabet.length)],
  ).join('')

const decimal = (value: { toString(): string }) => quantityText(quantity(value.toString()))

const latest = (dates: Date[]) =>
  new Date(Math.max(...dates.map((date) => date.getTime()))).toISOString()

function julStatus(lines: JulTruckRow['lines']): PreregTruck['status'] {
  if (lines.every((line) => line.status === 'COMPLETED' && line.loadingNoteNumber)) return 'READY'

  return lines.some((line) => JUL_ENDED.includes(line.status)) &&
    lines.every((line) => JUL_ENDED.includes(line.status) || line.status === 'COMPLETED')
    ? 'CANCELLED'
    : 'PENDING'
}

function julTrucks(row: JulTruckRow): PreregTruck[] {
  const groups: TruckGroup<JulTruckRow['lines'][number]>[] = row.isMulti
    ? [
        {
          code: row.truckCode,
          lines: row.lines,
        },
      ]
    : row.lines.map((line) => ({
        code: line.truckCode,
        lines: [line],
      }))

  return groups.flatMap(({ code, lines }) => {
    const first = lines[0]

    if (!code || !first) return []

    return [
      {
        truckCode: code,
        siteId: first.document.plant.code,
        kind: 'JUL' as const,
        status: julStatus(lines),
        registrationNumber: row.number,
        partner: {
          code: row.customer.username,
          name: row.customer.name,
        },
        driverLicenseNumber: first.driverLicenseNumber,
        driverName: first.driverName,
        plateNumber: first.vehiclePlateNumber,
        loadingDate: first.loadingDate?.toISOString().slice(0, 10) ?? null,
        mediaTransport: first.mediaTransport,
        remark: first.remark,
        lines: lines.map((line): PreregTruckLine => {
          const snapshot = documentSnapshot.parse(line.documentSnapshot)

          return {
            lineId: line.id,
            documentNumber: snapshot.referenceDocument,
            documentItem: null,
            contractNumber: snapshot.contractNumber || null,
            stoNumber: line.stoNumber ?? snapshot.stoNumber,
            material: snapshot.material,
            description: snapshot.description,
            sapPlant: snapshot.sapPlant,
            quantity: decimal(line.quantity),
            uom: snapshot.uom,
            loadingNoteNumber: line.loadingNoteNumber,
          }
        }),
        changedAt: latest(lines.map((line) => line.updatedAt)),
      },
    ]
  })
}

function belTrucks(row: BelTruckRow): PreregTruck[] {
  return row.lines.flatMap((line) => {
    if (!line.truckCode) return []

    const snapshot = belPoSnapshot.parse(line.documentSnapshot)

    return [
      {
        truckCode: line.truckCode,
        siteId: line.document.plant.code,
        kind: 'BEL' as const,
        status:
          line.status === 'APPROVED'
            ? 'READY'
            : BEL_ENDED.includes(line.status)
              ? 'CANCELLED'
              : 'PENDING',
        registrationNumber: row.number,
        partner: {
          code: row.vendor.username,
          name: row.vendor.name,
        },
        driverLicenseNumber: line.driverLicenseNumber,
        driverName: line.driverName,
        plateNumber: line.vehiclePlateNumber,
        loadingDate: line.loadingDate?.toISOString().slice(0, 10) ?? null,
        mediaTransport: line.mediaTransport,
        remark: line.remark,
        lines: [
          {
            lineId: line.id,
            documentNumber: snapshot.poNumber,
            documentItem: snapshot.poItem,
            contractNumber: null,
            stoNumber: null,
            material: snapshot.material,
            description: snapshot.description,
            sapPlant: snapshot.sapPlant,
            quantity: decimal(line.quantity),
            uom: snapshot.uom,
            loadingNoteNumber: null,
          },
        ],
        changedAt: line.updatedAt.toISOString(),
      },
    ]
  })
}

async function trucksOf(tx: Prisma.TransactionClient, kind: PreregTruck['kind'], id: string) {
  return kind === 'JUL'
    ? julTrucks(
        await tx.julRegistration.findUniqueOrThrow({
          where: { id },
          include: JUL_TRUCK_INCLUDE,
        }),
      )
    : belTrucks(
        await tx.belRegistration.findUniqueOrThrow({
          where: { id },
          include: BEL_TRUCK_INCLUDE,
        }),
      )
}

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

  /** Queues a truck for its plant when it becomes ready, and again if a ready truck is cancelled. */
  async publish(tx: Prisma.TransactionClient, kind: PreregTruck['kind'], registrationId: string) {
    for (const truck of await trucksOf(tx, kind, registrationId)) {
      if (truck.status === 'PENDING') continue

      const sent = await tx.syncOutbox.findMany({
        where: {
          aggregateId: truck.truckCode,
          eventType: EVENT,
        },
        orderBy: { id: 'asc' },
        select: { payload: true },
      })

      const last = preregTruckEvent.safeParse(sent.at(-1)?.payload).data?.payload.status

      if (truck.status === 'READY' ? last === 'READY' : last !== 'READY') continue

      const now = new Date().toISOString()

      const event: PreregTruckEvent = {
        eventId: randomUUID(),
        schemaVersion: 1,
        eventType: EVENT,
        aggregateId: truck.truckCode,
        aggregateVersion: sent.length,
        siteId: truck.siteId,
        source: 'ho',
        target: truck.siteId,
        occurredAt: truck.changedAt,
        recordedAt: now,
        payload: truck,
      }

      await tx.syncOutbox.create({
        data: {
          eventId: event.eventId,
          eventType: EVENT,
          siteId: truck.siteId,
          aggregateId: truck.truckCode,
          payload: event as unknown as Prisma.InputJsonValue,
          status: 'PENDING',
        },
      })
    }
  },

  /** Every truck of the registration that holds the code or number, in its current state. */
  async find(query: PreregTruckQuery): Promise<PreregTruck[]> {
    if (query.number) {
      const [jul, bel] = await Promise.all([
        prisma.julRegistration.findUnique({
          where: { number: query.number },
          include: JUL_TRUCK_INCLUDE,
        }),
        prisma.belRegistration.findUnique({
          where: { number: query.number },
          include: BEL_TRUCK_INCLUDE,
        }),
      ])

      return [...(jul ? julTrucks(jul) : []), ...(bel ? belTrucks(bel) : [])]
    }

    const code = query.code ?? ''

    const [trip, julLine, belLine] = await Promise.all([
      prisma.julRegistration.findUnique({
        where: { truckCode: code },
        select: { id: true },
      }),
      prisma.julLine.findUnique({
        where: { truckCode: code },
        select: { registrationId: true },
      }),
      prisma.belLine.findUnique({
        where: { truckCode: code },
        select: { registrationId: true },
      }),
    ])

    const trucks =
      trip || julLine
        ? await trucksOf(prisma, 'JUL', trip?.id ?? julLine!.registrationId)
        : belLine
          ? await trucksOf(prisma, 'BEL', belLine.registrationId)
          : []

    return trucks.filter((truck) => truck.truckCode === code)
  },
}
