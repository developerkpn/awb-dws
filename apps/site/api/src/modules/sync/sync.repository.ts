import type { DriverVehicleApprovedEvent, PreregTruckEvent } from '@awb/contracts'
import { prisma } from '../../config/prisma'
import type { Prisma } from '../../generated/prisma/client'

// Rows from the prereg sync are kept apart from SAP rows; lookups ignore them for now (offline fallback).
const PREREG = 'PREREG'

async function record(
  tx: Prisma.TransactionClient,
  sequenceNumber: number,
  event: DriverVehicleApprovedEvent | PreregTruckEvent,
) {
  await tx.syncInbox.create({
    data: {
      sequenceNumber,
      eventId: event.eventId,
      eventType: event.eventType,
      aggregateId: event.aggregateId,
      payload: JSON.stringify(event),
    },
  })

  const currentState = await tx.syncState.findUnique({
    where: { key: 'prereg_outbox' },
  })

  const nextSequence = Math.max(currentState?.lastSequence ?? 0, sequenceNumber)

  await tx.syncState.upsert({
    where: { key: 'prereg_outbox' },
    create: {
      key: 'prereg_outbox',
      lastSequence: nextSequence,
    },
    update: {
      lastSequence: nextSequence,
    },
  })
}

export default {
  async getLastSequence(key = 'prereg_outbox'): Promise<number> {
    const state = await prisma.syncState.findUnique({
      where: { key },
    })

    if (state) return state.lastSequence

    const lastInbox = await prisma.syncInbox.findFirst({
      orderBy: { sequenceNumber: 'desc' },
    })

    return lastInbox?.sequenceNumber ?? 0
  },

  async hasProcessedEvent(eventId: string): Promise<boolean> {
    const inbox = await prisma.syncInbox.findUnique({
      where: { eventId },
    })

    return inbox !== null
  },

  async upsertDriverAndVehicleFromApprovedEvent(params: {
    sequenceNumber: number
    event: DriverVehicleApprovedEvent
  }): Promise<{ applied: boolean }> {
    const { sequenceNumber, event } = params
    const { payload } = event

    return prisma.$transaction(async (tx) => {
      const existing = await tx.syncInbox.findUnique({
        where: { eventId: event.eventId },
      })

      if (existing) {
        if (existing.sequenceNumber !== sequenceNumber) throw new Error('Event sequence mismatch')

        return { applied: false }
      }

      const { driver, vehicle } = payload

      if (driver)
        await tx.driver.upsert({
          where: {
            licenseNumber_source: {
              licenseNumber: driver.licenseNumber,
              source: PREREG,
            },
          },
          create: {
            licenseNumber: driver.licenseNumber,
            source: PREREG,
            name: driver.name,
            address: driver.address,
            birthPlace: driver.birthPlace,
            birthDate: new Date(driver.birthDate),
            phone: driver.phone,
            city: driver.city ?? null,
            licensePhotoUrl: driver.licensePhotoUrl ?? null,
            driverPhotoUrl: driver.driverPhotoUrl ?? null,
            isActive: true,
          },
          update: {
            name: driver.name,
            address: driver.address,
            birthPlace: driver.birthPlace,
            birthDate: new Date(driver.birthDate),
            phone: driver.phone,
            city: driver.city ?? null,
            licensePhotoUrl: driver.licensePhotoUrl ?? null,
            driverPhotoUrl: driver.driverPhotoUrl ?? null,
            isActive: true,
          },
        })

      if (vehicle)
        await tx.vehicle.upsert({
          where: {
            plateNumber_source: {
              plateNumber: vehicle.plateNumber,
              source: PREREG,
            },
          },
          create: {
            plateNumber: vehicle.plateNumber,
            source: PREREG,
            transporterId: vehicle.transporterId ?? null,
            transporterName: vehicle.transporterName ?? null,
            transporterCode: vehicle.transporterCode ?? null,
            stnkPhotoUrl: vehicle.stnkPhotoUrl ?? null,
            isActive: true,
          },
          update: {
            transporterId: vehicle.transporterId ?? null,
            transporterName: vehicle.transporterName ?? null,
            transporterCode: vehicle.transporterCode ?? null,
            stnkPhotoUrl: vehicle.stnkPhotoUrl ?? null,
            isActive: true,
          },
        })

      await record(tx, sequenceNumber, event)

      return { applied: true }
    })
  },

  /** Keeps the newest state of a prereg truck bound for this plant. */
  async applyPreregTruck(params: {
    sequenceNumber: number
    event: PreregTruckEvent
  }): Promise<{ applied: boolean }> {
    const { sequenceNumber, event } = params
    const truck = event.payload

    return prisma.$transaction(async (tx) => {
      const existing = await tx.syncInbox.findUnique({
        where: { eventId: event.eventId },
      })

      if (existing) {
        if (existing.sequenceNumber !== sequenceNumber) throw new Error('Event sequence mismatch')

        return { applied: false }
      }

      const current = await tx.preregTruck.findUnique({
        where: { truckCode: truck.truckCode },
        select: { sequenceNumber: true },
      })

      if (!current || current.sequenceNumber < sequenceNumber) {
        const data = {
          kind: truck.kind,
          status: truck.status,
          registrationNumber: truck.registrationNumber,
          partnerCode: truck.partner.code,
          partnerName: truck.partner.name,
          driverLicenseNumber: truck.driverLicenseNumber,
          driverName: truck.driverName,
          plateNumber: truck.plateNumber,
          loadingDate: truck.loadingDate,
          payload: JSON.stringify(truck),
          sequenceNumber,
          changedAt: new Date(truck.changedAt),
        }

        await tx.preregTruck.upsert({
          where: { truckCode: truck.truckCode },
          create: {
            truckCode: truck.truckCode,
            ...data,
          },
          update: data,
        })
      }

      await record(tx, sequenceNumber, event)

      return { applied: true }
    })
  },

  async findDriverByLicense(licenseNumber: string) {
    return prisma.driver.findUnique({
      where: {
        licenseNumber_source: {
          licenseNumber,
          source: PREREG,
        },
      },
    })
  },

  async findVehicleByPlate(plateNumber: string) {
    return prisma.vehicle.findUnique({
      where: {
        plateNumber_source: {
          plateNumber,
          source: PREREG,
        },
      },
    })
  },

  async findInboxByEventId(eventId: string) {
    return prisma.syncInbox.findUnique({
      where: { eventId },
    })
  },

  async countInbox() {
    return prisma.syncInbox.count()
  },
}
