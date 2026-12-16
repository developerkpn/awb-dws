import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { RegistrationCreateInput } from '@awb/contracts'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import { env } from '../src/config/env'
import { prisma } from '../src/config/prisma'
import cctvService from '../src/modules/cctv/cctv.service'
import managerService from '../src/modules/manager/manager.service'
import {
  boxIou,
  judgeCamera,
  severityFor,
  severityForDrift,
  streamStatus,
  verdict,
  worstSeverity,
} from '../src/modules/cctv/cctv.rules'
import {
  createOperator,
  DRIVER_PHOTO,
  ORIGIN,
  resetOperators,
  seedSapMasters,
  signIn,
} from './helpers'
import type { MobileAuthUser } from '../src/types/tcs'

const manager: MobileAuthUser = {
  id: 'cctv-manager',
  username: 'cctv_manager',
  name: 'CCTV Manager',
  isActive: true,
  roles: ['manager'],
  roleLabels: { manager: 'Manager' },
}

describe('cctv rules', () => {
  it('passes only an empty perimeter, and a jerrycan only when one was looked for', () => {
    expect(verdict(0, 0)).toBe(true)
    expect(verdict(0, null)).toBe(true)
    expect(verdict(1, 0)).toBe(false)
    expect(verdict(0, 1)).toBe(false)
  })

  it('grades a person or jerrycan critical and an unreachable camera medium', () => {
    expect(severityFor(1, 0, true)).toBe('critical')
    expect(severityFor(0, 2, true)).toBe('critical')
    expect(severityFor(0, 0, true)).toBeNull()
    expect(severityFor(0, 0, false)).toBe('medium')
    expect(worstSeverity(['low', null, 'high', 'medium'])).toBe('high')
  })

  it('grades the truck drift in steps of 0.15 past the tolerance', () => {
    expect(severityForDrift(0.2, false)).toBeNull()
    expect(severityForDrift(0.4, false)).toBe('low')
    expect(severityForDrift(0.55, false)).toBe('medium')
    expect(severityForDrift(0.7, false)).toBe('high')
    expect(severityForDrift(0.9, false)).toBe('critical')
    expect(severityForDrift(null, true)).toBe('medium')

    const box = {
      x: 0,
      y: 0,
      w: 10,
      h: 10,
    }

    expect(boxIou(box, box)).toBe(1)

    expect(
      boxIou(box, {
        x: 5,
        y: 0,
        w: 10,
        h: 10,
      }),
    ).toBeCloseTo(50 / 150)
  })

  it('reads a stale or broken frame as reconnecting', () => {
    expect(
      streamStatus({
        frame_age_seconds: 1,
        stream_healthy: true,
      }),
    ).toBe('live')

    expect(
      streamStatus({
        frame_age_seconds: 30,
        stream_healthy: true,
      }),
    ).toBe('reconnecting')

    expect(
      streamStatus({
        frame_age_seconds: 1,
        stream_healthy: true,
        error: 'x',
      }),
    ).toBe('reconnecting')

    expect(streamStatus(null)).toBe('reconnecting')
  })

  it('checks drift only against a box locked at the data-reader tap', () => {
    const previous = env.CCTV_REQUIRE_POSITION_LOCK
    const weighedAt = new Date()

    const health = (box: { x: number; y: number; w: number; h: number } | null) => ({
      frame_age_seconds: 0.2,
      stream_healthy: true,
      people_count: 0,
      chair_count: box ? 1 : 0,
      truck_bbox: box,
      detection_log: [],
    })

    const locked = {
      x: 0,
      y: 0,
      w: 100,
      h: 100,
    }

    env.CCTV_REQUIRE_POSITION_LOCK = 'true'

    try {
      expect(judgeCamera(health(locked), weighedAt, locked).isValid).toBe(true)

      expect(
        judgeCamera(
          health({
            x: 90,
            y: 0,
            w: 100,
            h: 100,
          }),
          weighedAt,
          null,
        ).isValid,
      ).toBe(true)

      expect(
        judgeCamera(
          health({
            x: 90,
            y: 0,
            w: 100,
            h: 100,
          }),
          weighedAt,
          locked,
        ),
      ).toMatchObject({
        isValid: false,
        severity: 'critical',
      })

      expect(judgeCamera(health(null), weighedAt, locked)).toMatchObject({
        isValid: false,
        severity: 'medium',
      })
    } finally {
      env.CCTV_REQUIRE_POSITION_LOCK = previous
    }
  })

  it('judges the detections around the weigh instant only', () => {
    const weighedAt = new Date('2026-12-15T08:00:00Z')

    const at = (seconds: number, people: number) => ({
      timestamp: new Date(weighedAt.getTime() + seconds * 1000).toISOString(),
      person_count: people,
    })

    const health = (detections: ReturnType<typeof at>[]) => ({
      frame_age_seconds: 0.2,
      stream_healthy: true,
      people_count: 0,
      chair_count: 1,
      detection_log: detections,
    })

    // A person 30 s before the weighing does not count; one 2 s after it does.
    expect(judgeCamera(health([at(-30, 1), at(0, 0)]), weighedAt, null).isValid).toBe(true)

    const failed = judgeCamera(health([at(0, 0), at(2, 1)]), weighedAt, null)

    expect(failed).toMatchObject({
      isValid: false,
      severity: 'critical',
    })

    // An unreadable or stale camera passes, so a camera fault never stops the plant.
    expect(judgeCamera(null, weighedAt, null)).toMatchObject({
      isValid: true,
      passedWithoutCheck: expect.any(String),
    })
  })
})

describe('cctv at the weighbridge', () => {
  let agent: TestAgent
  let streamer: Server
  let port = 0
  let cards = 0
  const scene = { people: 0 }

  const saved = {
    enabled: env.CCTV_ENABLED,
    test: env.CCTV_TEST_ENDPOINTS,
    host: env.CCTV_STREAM_HOST,
    position: env.CCTV_REQUIRE_POSITION_LOCK,
  }

  const registration = (): RegistrationCreateInput => ({
    cardNumber: `CCTV-CARD-${++cards}`,
    driverPhoto: DRIVER_PHOTO,
    weighingType: '2X',
    plateNumber: 'B 9005 SDC',
    transporterCode: 'BMS',
    licenseNumber: '000815290110',
    driverName: 'AGIL HASAN',
    destinationCode: 'REF',
    hasOtherPartyWeight: false,
    dos: [
      {
        transactionCode: 'BEL',
        doNumber: 'SK01II02-00139',
        deductionKg: '0',
      },
    ],
    qualities: [
      {
        code: 'FFA',
        estateValue: '4.25',
      },
    ],
  })

  async function register() {
    const res = await agent.post('/api/registrations').set('Origin', ORIGIN).send(registration())

    expect(res.status, JSON.stringify(res.body)).toBe(201)

    return res.body.data as { id: string; number: string }
  }

  const start = (id: string) =>
    agent.post('/api/cctv/session/start').set('Origin', ORIGIN).send({
      registration_id: id,
      gate_type: 'IN',
      usage: 'WB1',
    })

  const weighIn = (id: string) =>
    agent.post(`/api/weighbridge/${id}/first`).set('Origin', ORIGIN).send({
      ticketRemark: 'CCTV',
      weightKg: '30000',
    })

  beforeAll(async () => {
    // A stand-in streamer: both cameras of WB1, people as the test sets them.
    streamer = createServer((req, res) => {
      const now = new Date().toISOString()

      const camera = () => ({
        ready: true,
        stream_healthy: true,
        frame_age_seconds: 0.1,
        people_count: scene.people,
        chair_count: 1,
        truck_bbox: {
          x: 10,
          y: 10,
          w: 100,
          h: 80,
        },
        detection_log: [
          {
            timestamp: now,
            person_count: scene.people,
          },
        ],
      })

      if (req.url === '/health') {
        res.setHeader('content-type', 'application/json')

        res.end(
          JSON.stringify({
            cameras: {
              side_a: camera(),
              side_b: camera(),
            },
          }),
        )

        return
      }

      res.end('ok')
    })

    await new Promise<void>((done) => streamer.listen(0, '127.0.0.1', done))
    port = (streamer.address() as AddressInfo).port

    env.CCTV_STREAM_HOST = '127.0.0.1'

    await prisma.driverInfraction.deleteMany({})
    await prisma.cctvLog.deleteMany({})

    await prisma.controller.deleteMany({
      where: {
        controllerIp: { startsWith: '10.97.' },
      },
    })

    await resetOperators('cctvtest_')
    await prisma.registration.deleteMany({})
    await seedSapMasters()
    await createOperator('cctvtest_operator')
    agent = await signIn('cctvtest_operator')

    await prisma.controller.createMany({
      data: ['side_a', 'side_b'].map((wbSide, index) => ({
        controllerIp: `10.97.0.${index + 1}`,
        usage: 'WB1',
        wbSide,
        isWbController: true,
        cctvIp: `10.97.1.${index + 1}`,
        cctvStreamPort: port,
      })),
    })
  })

  afterEach(() => {
    env.CCTV_ENABLED = saved.enabled
    env.CCTV_TEST_ENDPOINTS = saved.test
    env.CCTV_REQUIRE_POSITION_LOCK = saved.position
    scene.people = 0
  })

  afterAll(async () => {
    env.CCTV_STREAM_HOST = saved.host
    await prisma.driverInfraction.deleteMany({})
    await prisma.cctvLog.deleteMany({})

    await prisma.controller.deleteMany({
      where: {
        controllerIp: { startsWith: '10.97.' },
      },
    })

    await resetOperators('cctvtest_')
    await new Promise((done) => streamer.close(done))
  })

  it('leaves the weighing alone while CCTV is off', async () => {
    env.CCTV_ENABLED = 'false'

    const { id } = await register()
    const res = await weighIn(id)

    expect(res.status).toBe(200)
    expect(res.body.data.cctvMessage).toBeNull()
  })

  it('passes a clean weighing and moves the truck on', async () => {
    env.CCTV_ENABLED = 'true'

    const { id } = await register()

    expect((await start(id)).body.data).toMatchObject({
      session_status: 'running',
      cameras: 2,
      stream_urls: [
        `/cctv-stream/${port}/stream/side_a.mjpg`,
        `/cctv-stream/${port}/stream/side_b.mjpg`,
      ],
    })

    const status = await agent
      .get(`/api/cctv/session/status/${id}?gate_type=IN`)
      .set('Origin', ORIGIN)

    expect(status.body.data).toMatchObject({
      session_status: 'running',
      stream_status: 'live',
      person_count: 0,
    })

    // The kiosk data-reader tap locks where the truck stopped, on both cameras.
    expect(await cctvService.lockPosition(id, 'wb_in')).toBe(true)

    expect(
      await prisma.cctvLog.count({
        where: {
          registrationId: id,
          lockTruckBbox: { not: null },
        },
      }),
    ).toBe(2)

    const res = await weighIn(id)

    expect(res.status).toBe(200)
    expect(res.body.data.cctvMessage).toBeNull()
    expect(res.body.data.stageCode).not.toBe('wb_in')

    const row = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    expect(row.cctvValidation).toBe(true)
  })

  it('keeps the weight but holds the truck for a manager when someone is in the perimeter', async () => {
    env.CCTV_ENABLED = 'true'
    scene.people = 1

    const { id } = await register()

    await start(id)

    const res = await weighIn(id)

    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({ stageCode: 'wb_in' })
    expect(res.body.data.cctvMessage).toContain('menunggu keputusan manajer')

    const row = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    expect(row).toMatchObject({
      stageCode: 'wb_in',
      cctvValidation: false,
      cctvFailureSeverity: 'critical',
    })

    expect(
      await prisma.driverInfraction.count({
        where: { registrationId: id },
      }),
    ).toBe(1)

    const again = await weighIn(id)

    expect(again.status).toBe(409)
    expect(again.body.error).toContain("manager's CCTV decision")
  })

  it('for now a weighing without camera sessions passes without a check', async () => {
    env.CCTV_ENABLED = 'true'

    const { id } = await register()
    const res = await weighIn(id)

    expect(res.status).toBe(200)
    expect(res.body.data.cctvMessage).toBeNull()
    expect(res.body.data.stageCode).not.toBe('wb_in')

    expect(
      await prisma.driverInfraction.count({
        where: { registrationId: id },
      }),
    ).toBe(0)
  })

  it('force-validates only where the test endpoints are on, and the weighing then passes', async () => {
    env.CCTV_ENABLED = 'true'

    const { id } = await register()

    const force = () =>
      agent
        .post(`/api/cctv/session/force-validate/${id}`)
        .set('Origin', ORIGIN)
        .send({ gate_type: 'IN' })

    env.CCTV_TEST_ENDPOINTS = 'false'
    expect((await force()).status).toBe(403)

    env.CCTV_TEST_ENDPOINTS = 'true'

    const res = await force()

    expect(res.status).toBe(200)

    expect(res.body.data).toMatchObject({
      is_valid: true,
      cctv_validation: true,
    })

    // No camera ran for this truck, yet the forced check lets the weighing through.
    const weighed = await weighIn(id)

    expect(weighed.status).toBe(200)
    expect(weighed.body.data.cctvMessage).toBeNull()
    expect(weighed.body.data.stageCode).not.toBe('wb_in')
  })

  it('proxies only known stream ports', async () => {
    const res = await agent.get('/cctv-stream/1/stream/side_a.mjpg')

    expect(res.status).toBe(404)

    const known = await agent.get(`/cctv-stream/${port}/stream/side_a.mjpg`)

    expect(known.status).toBe(200)
    expect(known.text).toBe('ok')
  })

  it('a minor fault is weighed again: the cameras keep running and nothing is held against the truck', async () => {
    env.CCTV_ENABLED = 'true'
    env.CCTV_REQUIRE_POSITION_LOCK = 'true'

    const { id } = await register()

    await start(id)

    const lockAt = (box: object) =>
      prisma.cctvLog.updateMany({
        where: { registrationId: id },
        data: {
          lockTruckBbox: JSON.stringify(box),
        },
      })

    // Locked where the truck stood 40 % off its place now: a low drift.
    await lockAt({
      x: 10,
      y: 10,
      w: 100,
      h: 48,
    })

    const first = await weighIn(id)

    expect(first.status).toBe(409)
    expect(first.body.error).toContain('timbang lagi')

    expect(
      await prisma.cctvLog.count({
        where: {
          registrationId: id,
          sessionStatus: 'running',
        },
      }),
    ).toBe(2)

    expect(
      await prisma.registration.findUniqueOrThrow({
        where: { id },
      }),
    ).toMatchObject({
      cctvValidation: null,
      cctvFailureSeverity: null,
    })

    expect(
      await prisma.driverInfraction.count({
        where: { registrationId: id },
      }),
    ).toBe(0)

    await lockAt({
      x: 10,
      y: 10,
      w: 100,
      h: 80,
    })

    const again = await weighIn(id)

    expect(again.status).toBe(200)
    expect(again.body.data.stageCode).not.toBe('wb_in')
  })

  it('a manager cannot approve a truck at the weighbridge that CCTV did not hold', async () => {
    const { id } = await register()

    await expect(managerService.cctvOverride(manager, id, 'approve')).rejects.toMatchObject({
      statusCode: 409,
    })

    expect(
      (
        await prisma.registration.findUniqueOrThrow({
          where: { id },
        })
      ).stageCode,
    ).toBe('wb_in')
  })
})
