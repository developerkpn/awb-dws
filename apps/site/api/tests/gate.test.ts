import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import app from '../src/app'
import { parseGateConfig } from '../src/config/controllers'
import { env } from '../src/config/env'
import { prisma } from '../src/config/prisma'
import { GateStation } from '../src/devices/controller/gate.station'
import adminService from '../src/modules/admin/admin.service'
import { gateHandlers } from '../src/modules/gate/gate.service'
import labLeaderService from '../src/modules/lab-leader/lab-leader.service'
import managerRepository from '../src/modules/manager/manager.repository'
import managerService from '../src/modules/manager/manager.service'
import stageRepository from '../src/modules/stage/stage.repository'
import type { MobileAuthUser } from '../src/types/tcs'
import { signedPhotoUrl } from '../src/lib/photo-url'
import {
  createOperator,
  DRIVER_PHOTO,
  ORIGIN,
  resetOperators,
  seedSapMasters,
  signIn,
} from './helpers'

const CARD = '7700000001'
const BYPASS = '7700000999'

/** supertest calls from 127.0.0.1, so that IP is the controller board here; one board serves both WB1 sides. */
const mobileUser = (role: string): MobileAuthUser => ({
  id: `gatetest-${role}`,
  username: `gatetest_${role}`,
  name: role,
  isActive: true,
  roles: [role],
  roleLabels: { [role]: role },
})

const admin = mobileUser('admin')
const manager = mobileUser('manager')

/** The losing call of a race must get a clean 409, not a deadlock or other server error. */
const rejectedWith409 = (results: PromiseSettledResult<unknown>[]) =>
  results.filter(
    (r) => r.status === 'rejected' && (r.reason as { statusCode?: number }).statusCode === 409,
  ).length

const tap = (cardNo: string) => request(app).post('/api/gate/tap').send({ card_no: cardNo })

describe('gate taps', () => {
  let agent: TestAgent
  let registrationId: string

  beforeAll(async () => {
    await resetOperators('gatetest_')
    await prisma.registration.deleteMany({})
    await prisma.controller.deleteMany({})
    await prisma.bypassCardTap.deleteMany({})

    await prisma.rfidCard.deleteMany({
      where: { cardNumber: BYPASS },
    })

    await seedSapMasters()
    await createOperator('gatetest_operator')
    agent = await signIn('gatetest_operator')

    const res = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send({
        cardNumber: CARD,
        driverPhoto: DRIVER_PHOTO,
        weighingType: '2X',
        plateNumber: 'B 9005 SDC',
        transporterCode: 'BMS',
        licenseNumber: '000815290110',
        driverName: 'AGIL HASAN',
        hasOtherPartyWeight: false,
        dos: [
          {
            transactionCode: 'BEL',
            doNumber: 'SK01II02-00139',
            deductionKg: '100',
          },
        ],
        qualities: [
          {
            code: 'FFA',
            estateValue: '4.25',
          },
        ],
      })

    expect(res.status).toBe(201)
    registrationId = res.body.data.id

    await prisma.registration.update({
      where: { id: registrationId },
      data: { stageCode: 'wb_in' },
    })
  })

  afterAll(async () => {
    await prisma.controller.deleteMany({})
    await resetOperators('gatetest_')
  })

  it('refuses a tap from an IP that is not a controller', async () => {
    const res = await tap(CARD)

    expect(res.status).toBe(403)
  })

  it('records the WB IN tap once and asks for the barrier on side A', async () => {
    await prisma.controller.createMany({
      data: [
        {
          controllerIp: '127.0.0.1',
          usage: 'WB1',
          wbSide: 'side_a',
          isWbController: true,
        },
        {
          controllerIp: '127.0.0.1',
          usage: 'WB1',
          wbSide: 'side_b',
          isWbController: true,
        },
      ],
    })

    const first = await tap(CARD)

    expect(first.status).toBe(200)

    expect(first.body).toMatchObject({
      outcome: 'opened',
      command: 'not_connected',
      data: {
        wb_side: 'side_a',
        registration_id: registrationId,
        stage_code: 'wb_in',
      },
    })

    expect((await tap(CARD)).status).toBe(200)

    const taps = await prisma.tapRecord.findMany({
      where: { registrationId },
    })

    expect(taps).toHaveLength(1)

    expect(taps[0]).toMatchObject({
      stageCode: 'wb_in',
      tapType: 'IN',
      tapSource: 'gate_api',
      controllerUsage: 'WB1',
    })

    const stations = await adminService.wbStationStatus(admin)

    expect(stations.map((s) => s.usage)).toEqual(env.SITE_WEIGHBRIDGES.split(','))

    expect(stations.find((s) => s.usage === 'WB1')).toMatchObject({
      busy: true,
      registration_id: registrationId,
    })

    expect(stations.filter((s) => s.busy)).toHaveLength(1)
  })

  it('resolves a WB OUT tap on a shared board to side B', async () => {
    await prisma.registration.update({
      where: { id: registrationId },
      data: { stageCode: 'wb_out' },
    })

    const res = await tap(CARD)

    expect(res.body).toMatchObject({
      outcome: 'opened',
      data: { wb_side: 'side_b' },
    })
  })

  it('rejects a card with no active registration and a station stage at a WB board', async () => {
    const since = new Date(Date.now() - 1_000)
    const unknown = await tap('7700000002')

    expect(unknown.status).toBe(403)

    await vi.waitFor(async () =>
      expect(
        await prisma.controllerEvent.findFirst({
          where: {
            eventType: 'tap_rejected',
            detail: { contains: '7700000002' },
            createdAt: { gte: since },
          },
        }),
      ).toMatchObject({
        controllerIp: '127.0.0.1',
        detail: expect.stringContaining('No active registration for this card.'),
      }),
    )

    expect(unknown.body.outcome).toBe('rejected')

    const station = await prisma.flowStage.findFirst({
      where: {
        flow: {
          registrations: {
            some: { id: registrationId },
          },
        },
        stageType: { not: 'weighbridge' },
        stageCode: {
          notIn: ['wb_in', 'wb_out'],
        },
      },
    })

    expect(station).not.toBeNull()

    await prisma.registration.update({
      where: { id: registrationId },
      data: { stageCode: station?.stageCode },
    })

    const res = await tap(CARD)

    expect(res.status).toBe(403)
    expect(res.body.message).toContain('not the lab station')
  })

  it('opens for a bypass card without a registration and logs it', async () => {
    await prisma.rfidCard.create({
      data: {
        cardNumber: BYPASS,
        isBypassCard: true,
      },
    })

    const res = await tap(BYPASS)

    expect(res.body).toMatchObject({
      outcome: 'bypass',
      command: 'not_connected',
    })

    expect(
      await prisma.bypassCardTap.count({
        where: { cardNumber: BYPASS },
      }),
    ).toBe(1)
  })

  it('routes a truck rejected by the manager after its first weight to WB OUT', async () => {
    const operator = await prisma.user.findUniqueOrThrow({
      where: { username: 'gatetest_operator' },
    })

    await prisma.weighing.deleteMany({
      where: { registrationId },
    })

    await prisma.weighing.create({
      data: {
        registrationId,
        number: 'GATETEST-0001',
        reportDate: new Date('2026-12-10T00:00:00Z'),
        firstWeightKg: '30000',
        firstWeighedAt: new Date(),
        firstWeighedById: operator.id,
      },
    })

    await prisma.registration.update({
      where: { id: registrationId },
      data: {
        stageCode: 'sampling',
        status: 'ACTIVE',
      },
    })

    await managerService.cctvOverride(manager, registrationId, 'reject', 'test')

    const after = await prisma.registration.findUniqueOrThrow({
      where: { id: registrationId },
    })

    expect(after).toMatchObject({
      stageCode: 'wb_out',
      status: 'ACTIVE',
    })

    expect(
      (
        await prisma.weighing.findUniqueOrThrow({
          where: { registrationId },
        })
      ).status,
    ).toBe('OPEN')
  })

  const atSampling = async (withOpenWeighing: boolean) => {
    const operator = await prisma.user.findUniqueOrThrow({
      where: { username: 'gatetest_operator' },
    })

    await prisma.managerCheck.deleteMany({
      where: { registrationId },
    })

    await prisma.cancelRequest.deleteMany({
      where: { registrationId },
    })

    await prisma.weighing.deleteMany({
      where: { registrationId },
    })

    if (withOpenWeighing)
      await prisma.weighing.create({
        data: {
          registrationId,
          number: 'GATETEST-0002',
          reportDate: new Date('2026-12-10T00:00:00Z'),
          firstWeightKg: '30000',
          firstWeighedAt: new Date(),
          firstWeighedById: operator.id,
        },
      })

    return prisma.registration.update({
      where: { id: registrationId },
      data: {
        stageCode: 'sampling',
        status: 'ON_HOLD',
        holdStageCode: null,
      },
    })
  }

  const pendingCheck = async () => {
    const reg = await prisma.registration.findUniqueOrThrow({
      where: { id: registrationId },
    })

    return prisma.managerCheck.create({
      data: {
        registrationId,
        flowCode: reg.flowCode,
        stageCode: 'sampling',
        cycleCount: reg.cycleCount,
        retryCounter: reg.retryCounter,
      },
    })
  }

  it('lets only one of two simultaneous random-check approvals move the truck', async () => {
    await atSampling(false)

    const check = await pendingCheck()

    // Both approvals read the PENDING check before either writes, as two managers tapping at once.
    const read = managerRepository.findManagerCheckWithRegistration.bind(managerRepository)
    let arrived = 0
    let release!: () => void
    const bothRead = new Promise<void>((resolve) => (release = resolve))

    const spy = vi
      .spyOn(managerRepository, 'findManagerCheckWithRegistration')
      .mockImplementation((async (id: string) => {
        const row = await read(id)

        if (++arrived === 2) release()

        await bothRead

        return row
      }) as never)

    const results = await Promise.allSettled([
      managerService.decideManagerCheck(manager, check.id, 'approve'),
      managerService.decideManagerCheck(manager, check.id, 'approve'),
    ])

    spy.mockRestore()
    expect(arrived).toBe(2)
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])

    const after = await prisma.registration.findUniqueOrThrow({
      where: { id: registrationId },
    })

    const stages = await prisma.flowStage.findMany({
      where: { flowCode: after.flowCode },
      orderBy: { stepOrder: 'asc' },
    })

    const codes = stages.map((st) => st.stageCode)

    expect(codes.indexOf(after.stageCode)).toBe(codes.indexOf('sampling') + 1)
  })

  it('routes a truck whose random check is rejected after its first weight to WB OUT', async () => {
    await atSampling(true)

    const check = await pendingCheck()

    await managerService.decideManagerCheck(manager, check.id, 'reject')

    expect(
      await prisma.registration.findUniqueOrThrow({
        where: { id: registrationId },
      }),
    ).toMatchObject({
      stageCode: 'wb_out',
      status: 'ACTIVE',
    })
  })

  it('cancels the open weighing when a cancellation is approved after the first weight', async () => {
    await atSampling(true)

    const request = await prisma.cancelRequest.create({
      data: {
        registrationId,
        reason: 'test',
      },
    })

    const operator = await prisma.user.findUniqueOrThrow({
      where: { username: 'gatetest_operator' },
    })

    await managerService.decideCancelRequest(
      {
        ...manager,
        id: operator.id,
      },
      request.id,
      'approve',
    )

    expect(
      (
        await prisma.registration.findUniqueOrThrow({
          where: { id: registrationId },
        })
      ).status,
    ).toBe('CANCELLED')

    expect(
      (
        await prisma.weighing.findUniqueOrThrow({
          where: { registrationId },
        })
      ).status,
    ).toBe('CANCELLED')
  })

  it('serves only raster stage photos, with nosniff', async () => {
    const reg = await prisma.registration.findUniqueOrThrow({
      where: { id: registrationId },
    })

    const photo = (photoData: string) =>
      prisma.stagePhoto.create({
        data: {
          registrationId,
          flowCode: reg.flowCode,
          stageCode: 'sampling',
          photoData,
        },
      })

    const jpeg = await photo('data:image/jpeg;base64,aGVsbG8=')
    const svg = await photo('data:image/svg+xml;base64,PHN2Zy8+')
    const jpg = await photo('data:image/jpg;base64,aGVsbG8=')
    const path = (id: string) => new URL(signedPhotoUrl('http://x', id)).pathname
    const query = (id: string) => new URL(signedPhotoUrl('http://x', id)).search

    const ok = await request(app).get(path(jpeg.id) + query(jpeg.id))

    expect(ok.status).toBe(200)
    expect(ok.headers['content-type']).toBe('image/jpeg')
    expect(ok.headers['x-content-type-options']).toBe('nosniff')

    const jpgRes = await request(app).get(path(jpg.id) + query(jpg.id))

    expect(jpgRes.status).toBe(200)
    expect(jpgRes.headers['content-type']).toBe('image/jpeg')

    const blocked = await request(app).get(path(svg.id) + query(svg.id))

    expect(blocked.status).toBe(415)

    await prisma.stagePhoto.deleteMany({
      where: { registrationId },
    })
  })

  it('counts drops and failed connects from the station status events', async () => {
    const controller = await prisma.controller.findFirstOrThrow()

    const key = {
      controllerIp: controller.controllerIp,
      controllerPort: controller.controllerPort,
    }

    const t0 = Date.now()

    await prisma.controllerEvent.deleteMany({ where: key })

    await prisma.controllerEvent.createMany({
      data: ['connecting', 'connected', 'connection_lost', 'connecting', 'connect_failed'].map(
        (eventType, i) => ({
          ...key,
          eventType,
          occurredAt: new Date(t0 - 5_000 + i * 1_000),
        }),
      ),
    })

    const health = await adminService.controllerHealth(admin)

    expect(health.find((h) => h.controller_id === controller.id)).toMatchObject({
      disconnects_today: 1,
      connect_failures_today: 1,
    })
  })

  it('records an unloading truck at the loading station reader, which serves both', async () => {
    await prisma.weighing.deleteMany({
      where: { registrationId },
    })

    await prisma.registration.update({
      where: { id: registrationId },
      data: {
        stageCode: 'unloading',
        status: 'ACTIVE',
        holdStageCode: null,
      },
    })

    const loading = await prisma.controller.create({
      data: {
        controllerIp: '127.0.0.1',
        usage: 'LOADING',
        isWbController: false,
      },
    })

    const res = await tap(CARD)

    await prisma.controller.delete({
      where: { id: loading.id },
    })

    expect(res.body).toMatchObject({
      outcome: 'recorded',
      data: { stage_code: 'unloading' },
    })
  })

  it('opens the side of the reader a bypass card was tapped at', async () => {
    const side = (id: number, wbSide: string, reader: number, open: string, inputs: number[]) => ({
      id,
      host: '10.9.9.9',
      port: 50000,
      usage: 'WB1',
      wbSide,
      isWbController: true,
      sensorCount: 0,
      gate: parseGateConfig(
        JSON.stringify({
          reader,
          open_cmd: open,
          close_cmd: `${open}C`,
          tracked_inputs: inputs,
        }),
      ),
    })

    const station = new GateStation(
      [side(91, 'side_a', 1, 'OPEN1', [1]), side(92, 'side_b', 2, 'OPEN5', [2])],
      gateHandlers,
    )

    const send = vi.spyOn(station.connection, 'sendCommand').mockReturnValue(true)

    const result = await station.handleTap(BYPASS, 'controller', 2)

    expect(result.outcome).toBe('bypass')
    expect(send).toHaveBeenCalledWith('OPEN5')
    expect(send).not.toHaveBeenCalledWith('OPEN1')
  })

  /** Lets the first two reads of the registration finish before either caller goes on. */
  const overlapRegistrationReads = () => {
    const read = stageRepository.findRegistrationWithFlow.bind(stageRepository)
    let arrived = 0
    let release!: () => void
    const both = new Promise<void>((resolve) => (release = resolve))

    const spy = vi.spyOn(stageRepository, 'findRegistrationWithFlow').mockImplementation((async (
      ...args: Parameters<typeof read>
    ) => {
      const row = await read(...args)

      if (++arrived <= 2) {
        if (arrived === 2) release()

        await both
      }

      return row
    }) as never)

    return {
      spy,
      arrived: () => arrived,
    }
  }

  it('lets only one of two simultaneous lab-hold decisions settle the truck', async () => {
    await atSampling(false)

    await prisma.registration.update({
      where: { id: registrationId },
      data: {
        stageCode: 'lab',
        status: 'ON_HOLD',
        holdStageCode: 'lab',
      },
    })

    const operator = await prisma.user.findUniqueOrThrow({
      where: { username: 'gatetest_operator' },
    })

    const leader = {
      ...mobileUser('shift_lab_leader'),
      id: operator.id,
    }

    const overlap = overlapRegistrationReads()

    const results = await Promise.allSettled([
      labLeaderService.decideHold(leader, registrationId, { decision: 'approve' }),
      labLeaderService.decideHold(leader, registrationId, { decision: 'approve' }),
    ])

    overlap.spy.mockRestore()
    expect(overlap.arrived()).toBeGreaterThanOrEqual(2)
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(rejectedWith409(results)).toBe(1)

    expect(
      await prisma.stageSubmission.count({
        where: {
          registrationId,
          stageCode: 'lab',
          status: 'approved',
        },
      }),
    ).toBe(1)
  })

  it('lets only one of two simultaneous CCTV override approvals through', async () => {
    await atSampling(false)

    const overlap = overlapRegistrationReads()

    const results = await Promise.allSettled([
      managerService.cctvOverride(manager, registrationId, 'approve'),
      managerService.cctvOverride(manager, registrationId, 'approve'),
    ])

    overlap.spy.mockRestore()
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(rejectedWith409(results)).toBe(1)
  })

  it('opens the barrier of the tapped reader when two weighbridges share a board and a side', async () => {
    await prisma.tapRecord.deleteMany({
      where: { registrationId },
    })

    await prisma.weighing.deleteMany({
      where: { registrationId },
    })

    await prisma.registration.update({
      where: { id: registrationId },
      data: {
        stageCode: 'wb_in',
        status: 'ACTIVE',
        holdStageCode: null,
      },
    })

    const row = (id: number, usage: string, reader: number, open: string, input: number) => ({
      id,
      host: '10.9.9.8',
      port: 50000,
      usage,
      wbSide: 'side_a',
      isWbController: true,
      sensorCount: 0,
      gate: parseGateConfig(
        JSON.stringify({
          reader,
          open_cmd: open,
          close_cmd: `${open}C`,
          tracked_inputs: [input],
        }),
      ),
    })

    const station = new GateStation(
      [row(81, 'WB1', 1, 'OPEN1', 1), row(82, 'WB2', 2, 'OPEN5', 2)],
      gateHandlers,
    )

    const send = vi.spyOn(station.connection, 'sendCommand').mockReturnValue(true)

    const result = await station.handleTap(CARD, 'controller', 2)

    expect(result.outcome).toBe('opened')
    expect(send).toHaveBeenCalledWith('OPEN5')
    expect(send).not.toHaveBeenCalledWith('OPEN1')

    expect(
      (
        await prisma.tapRecord.findFirstOrThrow({
          where: { registrationId },
        })
      ).controllerUsage,
    ).toBe('WB2')

    // Sent back to WB1 and tapped there: the same tap row now says WB1.
    await station.handleTap(CARD, 'controller', 1)

    const taps = await prisma.tapRecord.findMany({
      where: { registrationId },
    })

    expect(taps).toHaveLength(1)
    expect(taps[0]!.controllerUsage).toBe('WB1')
  })

  /** Holds the first two calls of a repository read until both have read, as two managers at once. */
  const overlapReads = <K extends string>(
    repo: Record<K, (...args: never[]) => unknown>,
    key: K,
  ) => {
    const read = (repo[key] as (...args: unknown[]) => Promise<unknown>).bind(repo)
    let arrived = 0
    let release!: () => void
    const both = new Promise<void>((resolve) => (release = resolve))

    return vi
      .spyOn(repo as Record<string, () => unknown>, key as string)
      .mockImplementation((async (...args: unknown[]) => {
        const row = await read(...args)

        if (++arrived <= 2) {
          if (arrived === 2) release()

          await both
        }

        return row
      }) as never)
  }

  const operatorManager = async () => ({
    ...manager,
    id: (
      await prisma.user.findUniqueOrThrow({
        where: { username: 'gatetest_operator' },
      })
    ).id,
  })

  it('applies a cancellation only once when two managers approve it at the same moment', async () => {
    await atSampling(false)

    await prisma.registration.update({
      where: { id: registrationId },
      data: { status: 'ACTIVE' },
    })

    const request = await prisma.cancelRequest.create({
      data: {
        registrationId,
        reason: 'test',
      },
    })

    const user = await operatorManager()
    const spy = overlapReads(managerRepository, 'findCancelRequestById')

    const results = await Promise.allSettled([
      managerService.decideCancelRequest(user, request.id, 'approve'),
      managerService.decideCancelRequest(user, request.id, 'approve'),
    ])

    spy.mockRestore()
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])

    expect(
      results.filter(
        (r) =>
          r.status === 'rejected' &&
          [409, 422].includes((r.reason as { statusCode?: number }).statusCode ?? 500),
      ),
    ).toHaveLength(1)
  })

  it('applies a readopt only once when two managers approve it at the same moment', async () => {
    await atSampling(false)

    await prisma.registration.update({
      where: { id: registrationId },
      data: { status: 'ACTIVE' },
    })

    await prisma.readoptRequest.deleteMany({
      where: { registrationId },
    })

    const request = await prisma.readoptRequest.create({
      data: { registrationId } as never,
    })

    const user = await operatorManager()
    const spy = overlapReads(managerRepository, 'findReadoptRequestById')

    const results = await Promise.allSettled([
      managerService.decideReadoptRequest(user, request.id, { decision: 'approve' }),
      managerService.decideReadoptRequest(user, request.id, { decision: 'approve' }),
    ])

    spy.mockRestore()
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])

    expect(
      results.filter(
        (r) =>
          r.status === 'rejected' &&
          [409, 422].includes((r.reason as { statusCode?: number }).statusCode ?? 500),
      ),
    ).toHaveLength(1)
  })

  it('lets only a signed-in operator open the barrier from the app', async () => {
    const controller = await prisma.controller.findFirstOrThrow()

    const anonymous = await request(app)
      .post(`/api/gate/${controller.id}/open`)
      .set('Origin', ORIGIN)

    expect(anonymous.status).toBe(401)

    const open = (body: object) =>
      agent.post(`/api/gate/${controller.id}/open`).set('Origin', ORIGIN).send(body)

    expect((await open({})).status).toBe(422)

    const res = await open({ reason: 'Truk mogok di timbangan' })

    expect(res.status).toBe(200)
    expect(res.body.data.result).toBe('not_found')

    // Who opened it and why is kept with the controller's events.
    expect(
      await prisma.controllerEvent.findFirst({
        where: {
          eventType: 'manual_open',
          controllerIp: controller.controllerIp,
        },
        orderBy: { occurredAt: 'desc' },
      }),
    ).toMatchObject({
      detail: expect.stringContaining('Truk mogok di timbangan'),
    })
  })
})
