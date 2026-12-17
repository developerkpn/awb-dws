import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PreregTruck, PreregTruckEvent } from '@awb/contracts'
import { env } from '../src/config/env'
import { prisma } from '../src/config/prisma'
import syncService from '../src/modules/sync/sync.service'
import preregService from '../src/modules/prereg/prereg.service'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

function truck(overrides: Partial<PreregTruck> = {}): PreregTruck {
  return {
    truckCode: 'PR-7K3M9QX2',
    siteId: env.SITE_ID,
    kind: 'JUL',
    status: 'READY',
    registrationNumber: 'JUL-0F6C1B0E-3D7A-4E55-9C1E-1A2B3C4D5E6F',
    partner: {
      code: 'CU00010000',
      name: 'PT Customer Fixture',
    },
    driverLicenseNumber: '000815290110',
    driverName: 'Andre',
    plateNumber: 'KB 1234 XY',
    loadingDate: '2026-12-18',
    mediaTransport: 'T',
    remark: null,
    lines: [
      {
        lineId: randomUUID(),
        documentNumber: '1171100059',
        documentItem: null,
        contractNumber: '3110000123',
        stoNumber: null,
        material: '8010-10.10010',
        description: 'CPO',
        sapPlant: 'EU21',
        quantity: '30000',
        uom: 'KG',
        loadingNoteNumber: '0080001234',
      },
    ],
    changedAt: '2026-12-17T03:00:00.000Z',
    ...overrides,
  }
}

function event(payload: PreregTruck, version = 0): PreregTruckEvent {
  return {
    eventId: randomUUID(),
    schemaVersion: 1,
    eventType: 'prereg_truck.changed',
    aggregateId: payload.truckCode,
    aggregateVersion: version,
    siteId: env.SITE_ID,
    source: 'ho',
    target: env.SITE_ID,
    occurredAt: payload.changedAt,
    recordedAt: payload.changedAt,
    payload,
  }
}

function serveOutbox(messages: { id: number; event: unknown }[]) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    if (input.toString().includes('/api/internal/sync/ack'))
      return json({
        success: true,
        data: { acknowledgedCount: 1 },
      })

    return json({
      success: true,
      data: {
        messages: messages.map(({ id, event: body }) => {
          const envelope = body as PreregTruckEvent

          return {
            id,
            eventId: envelope.eventId,
            eventType: envelope.eventType,
            siteId: env.SITE_ID,
            aggregateId: envelope.aggregateId,
            payload: body,
          }
        }),
        lastId: messages.at(-1)?.id ?? 0,
      },
    })
  })
}

describe('Prereg trucks from HO', () => {
  beforeEach(async () => {
    vi.restoreAllMocks()
    await prisma.preregTruck.deleteMany()
    await prisma.syncInbox.deleteMany()
    await prisma.syncState.deleteMany()
  })

  afterAll(async () => {
    vi.restoreAllMocks()
    await prisma.preregTruck.deleteMany()
    await prisma.syncInbox.deleteMany()
    await prisma.syncState.deleteMany()
  })

  it('stores a ready truck from the outbox and keeps the newest state', async () => {
    serveOutbox([
      {
        id: 201,
        event: event(truck()),
      },
    ])

    expect(await syncService.pullAndProcess()).toMatchObject({
      success: true,
      processedCount: 1,
      lastSequence: 201,
    })

    expect(
      await prisma.preregTruck.findUniqueOrThrow({
        where: { truckCode: 'PR-7K3M9QX2' },
      }),
    ).toMatchObject({
      kind: 'JUL',
      status: 'READY',
      plateNumber: 'KB 1234 XY',
      sequenceNumber: 201,
    })

    vi.restoreAllMocks()

    serveOutbox([
      {
        id: 202,
        event: event(truck({ status: 'CANCELLED' }), 1),
      },
    ])

    expect((await syncService.pullAndProcess()).processedCount).toBe(1)

    expect(
      (
        await prisma.preregTruck.findUniqueOrThrow({
          where: { truckCode: 'PR-7K3M9QX2' },
        })
      ).status,
    ).toBe('CANCELLED')
  })

  it('stops at a truck event that does not match its envelope', async () => {
    const wrong = event(truck())

    serveOutbox([
      {
        id: 301,
        event: {
          ...wrong,
          aggregateId: 'PR-AAAAAAAA',
        },
      },
    ])

    expect(await syncService.pullAndProcess()).toMatchObject({
      success: false,
      blockedSequence: 301,
    })

    expect(await prisma.preregTruck.count()).toBe(0)
  })

  it('finds a truck on the plant first and asks HO only when it has not arrived', async () => {
    serveOutbox([
      {
        id: 401,
        event: event(truck()),
      },
    ])

    await syncService.pullAndProcess()
    vi.restoreAllMocks()

    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    expect((await preregService.find({ code: 'PR-7K3M9QX2' }))[0]?.plateNumber).toBe('KB 1234 XY')

    expect(
      (await preregService.find({ number: 'JUL-0F6C1B0E-3D7A-4E55-9C1E-1A2B3C4D5E6F' })).length,
    ).toBe(1)

    expect(fetchSpy).not.toHaveBeenCalled()

    const fromHo = truck({
      truckCode: 'PR-BBBBBBBB',
      kind: 'BEL',
    })

    fetchSpy.mockResolvedValue(
      json({
        success: true,
        data: {
          trucks: [fromHo],
        },
      }),
    )

    expect(await preregService.find({ code: 'PR-BBBBBBBB' })).toEqual([fromHo])

    const [url, init] = fetchSpy.mock.calls[0]!

    expect(url.toString()).toContain(
      `/api/internal/prereg/trucks?code=PR-BBBBBBBB&siteId=${env.SITE_ID}`,
    )

    expect(init?.headers).toMatchObject({ 'x-service-key': env.INTERNAL_SERVICE_KEY })

    fetchSpy.mockRejectedValue(new TypeError('fetch failed'))

    await expect(preregService.find({ code: 'PR-CCCCCCCC' })).rejects.toMatchObject({
      statusCode: 502,
    })
  })
})
