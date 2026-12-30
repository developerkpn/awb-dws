import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import type { MobileAuthUser } from '../src/types/tcs'
import app from '../src/app'
import { env } from '../src/config/env'
import { barriersOf, bridgeSides, loadControllers } from '../src/config/controllers'
import { prisma } from '../src/config/prisma'
import { clearReadings, currentReading, noteDamaged, noteFrame, readsEmpty } from '../src/devices'
import { Prisma } from '../src/generated/prisma/client'
import { LineReader, parseIndicatorLine } from '../src/devices/indicator/indicator.protocol'
import { serialByKey } from '../src/lib/serial'
import cctvService from '../src/modules/cctv/cctv.service'
import journeyService from '../src/modules/journey/journey.service'
import gateRepository from '../src/modules/gate/gate.repository'
import { gateHandlers } from '../src/modules/gate/gate.service'
import managerService from '../src/modules/manager/manager.service'
import { lastScreenOf, publishScreen } from '../src/realtime/lane-hub'
import holdRepository from '../src/modules/weighbridge/hold.repository'
import holdService from '../src/modules/weighbridge/hold.service'
import laneRepository from '../src/modules/weighbridge/lane.repository'
import laneService from '../src/modules/weighbridge/lane.service'
import weighbridgeService, {
  trucksOnWeighbridges,
  WeighingHeldError,
} from '../src/modules/weighbridge/weighbridge.service'
import {
  createOperator,
  DRIVER_PHOTO,
  ORIGIN,
  resetOperators,
  seedSapMasters,
  signIn,
} from './helpers'

const LANE = 'WB1'

const manager: MobileAuthUser = {
  id: 'lanetest-manager',
  username: 'lanetest_manager',
  name: 'manager',
  isActive: true,
  roles: ['manager'],
  roleLabels: { manager: 'manager' },
}

const CARD_A = '7800000001'
const CARD_B = '7800000002'
const CARD_C = '7800000003'
const CARD_D = '7800000004'
const CARD_E = '7800000005'
const CARD_F = '7800000006'
const CARD_G = '7800000007'
const CARD_H = '7800000008'
const CARD_J = '7800000010'
const CARD_K = '7800000011'
const CARD_L = '7800000012'
const CARD_M = '7800000013'
const CARD_N = '7800000014'
const CARD_O = '7800000015'
const CARD_P = '7800000016'
const CARD_Q = '7800000017'
const CARD_R = '7800000018'
const CARD_S = '7800000019'
const CARD_T = '7800000020'
const CARD_USB = '7800000099'
const SECURITY_CARD = '7899999999'

/**
 * supertest calls from 127.0.0.1; a tap without a reader is the entry barrier of the truck's side.
 * The barrier needs a readable indicator, so an unread lane gets an empty bridge (0 kg) first.
 */
const entryTap = (cardNo: string) => {
  if (!currentReading(LANE)) weigh(0)

  return request(app).post('/api/gate/tap').send({ card_no: cardNo })
}

/** Reader 2 of that board is the WB1 data reader, reader 5 its capture reader. */
const kioskTap = (cardNo: string, reader: number) =>
  request(app).post('/api/gate/tap').send({
    card_no: cardNo,
    reader,
  })

const dataTap = (cardNo: string) => kioskTap(cardNo, 2)
const captureTap = (cardNo: string) => kioskTap(cardNo, 5)

/** Puts a weight on the WB1 indicator that has held for 3 s (stable) or is still moving. */
function weigh(kg: number, stable = true) {
  const now = Date.now()

  noteFrame(
    LANE,
    {
      kg,
      flag: stable ? 'stable' : 'unstable',
    },
    now - 3_000,
  )

  noteFrame(
    LANE,
    {
      kg,
      flag: stable ? 'stable' : 'unstable',
    },
    now,
  )
}

describe('indicator readings', () => {
  it('reads whole weight lines', () => {
    expect(parseIndicatorLine('ST,GS,+0012340kg')).toEqual({
      kg: 12340,
      flag: 'stable',
    })

    expect(parseIndicatorLine('US,GS,-  12.35t')).toEqual({
      kg: -12350,
      flag: 'unstable',
    })
  })

  it.each([
    ['a letter inside the number', 'ST,GS,+003#9187kg'],
    ['a letter before the last digits', 'ST,GS,+003000#0kg'],
    ['a control character inside the number', 'ST,GS,+0010\u0000390kg'],
    ['a lost digit', 'ST,GS,+001039kg'],
    ['a doubled digit', 'ST,GS,+00103900kg'],
    ['a space inside the number', 'ST,GS,+00 0390kg'],
    ['a cut-off start', '0390kg'],
    ['a cut-off end', 'ST,GS,+0010390'],
    ['two lines run together', 'ST,GS,+00103ST,GS,+0010390kg'],
    ['a damaged flag', 'S\u00d4,GS,+0010390kg'],
    ['a damaged unit', 'ST,GS,+0010390k\u00e7'],
    ['a missing sign', 'ST,GS,0010390kg'],
    ['only noise', '\u00ff\u00fe\u0081@#kg'],
    ['overload', 'OL,GS,+0000000kg'],
    ['a net weight', 'ST,NT,+0002340kg'],
  ])('refuses %s instead of guessing', (_, line) => {
    expect(parseIndicatorLine(line)).toBeNull()
  })

  it('splits a stream into lines', () => {
    const reader = new LineReader()

    expect(reader.push('ST,GS,+001')).toEqual([])
    expect(reader.push('0000kg\r\nST,GS')).toEqual(['ST,GS,+0010000kg'])
  })

  it('is stable only after the weight held within the tolerance', () => {
    clearReadings()

    const start = Date.now()

    expect(
      noteFrame(
        'T1',
        {
          kg: 10_000,
          flag: null,
        },
        start,
      ).stable,
    ).toBe(false)

    expect(
      noteFrame(
        'T1',
        {
          kg: 10_010,
          flag: null,
        },
        start + 2_500,
      ).stable,
    ).toBe(false)

    // The same weight a second time confirms it.
    expect(
      noteFrame(
        'T1',
        {
          kg: 10_010,
          flag: null,
        },
        start + 2_750,
      ).stable,
    ).toBe(true)

    expect(
      noteFrame(
        'T1',
        {
          kg: 10_500,
          flag: null,
        },
        start + 3_000,
      ).stable,
    ).toBe(false)

    expect(
      noteFrame(
        'T1',
        {
          kg: 10_500,
          flag: 'unstable',
        },
        start + 6_000,
      ).stable,
    ).toBe(false)
  })

  it('must settle again after a damaged line, and logs the damage once a minute', () => {
    clearReadings()

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const start = Date.now()

    const frame = {
      kg: 10_000,
      flag: 'stable',
    } as const

    noteFrame('T2', frame, start)
    expect(noteFrame('T2', frame, start + 2_100).stable).toBe(true)

    noteDamaged('T2', 'ST,GS,+001#000kg', start + 2_200)
    noteDamaged('T2', 'ST,GS,+001#000kg', start + 2_300)

    expect(currentReading('T2', start + 2_300)).toMatchObject({
      kg: 10_000,
      stable: false,
    })

    expect(noteFrame('T2', frame, start + 2_400).stable).toBe(false)
    expect(noteFrame('T2', frame, start + 4_500).stable).toBe(true)

    // Only damage from here on: the last good weight does not stay usable.
    noteDamaged('T2', 'x', start + 7_600)
    expect(currentReading('T2', start + 7_600)).toBeNull()

    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('reads empty only when settled around zero', () => {
    const reading = (kg: number, stable = true) => ({
      kg,
      stable,
      at: 0,
    })

    expect(readsEmpty(reading(0))).toBe(true)
    expect(readsEmpty(reading(-40))).toBe(true)
    expect(readsEmpty(reading(0, false))).toBe(false)
    expect(readsEmpty(reading(-5_000))).toBe(false)
    expect(readsEmpty(reading(800))).toBe(false)
    expect(readsEmpty(null)).toBe(false)
  })
})

describe('lane helpers', () => {
  it('leaves WB IN by side B and WB OUT by side A', async () => {
    expect(bridgeSides('FIRST')).toEqual({
      entry: 'side_a',
      exit: 'side_b',
    })

    expect(bridgeSides('SECOND')).toEqual({
      entry: 'side_b',
      exit: 'side_a',
    })
  })

  it('runs saves of one truck one after another, other trucks side by side', async () => {
    const oneAtATime = serialByKey()
    const order: string[] = []

    const step = (key: string, name: string, ms: number) =>
      oneAtATime(key, async () => {
        order.push(`${name} start`)
        await new Promise((done) => setTimeout(done, ms))
        order.push(`${name} end`)
      })

    await Promise.all([step('a', 'a1', 30), step('a', 'a2', 0), step('b', 'b1', 0)])

    expect(order.indexOf('a1 end')).toBeLessThan(order.indexOf('a2 start'))
    expect(order.indexOf('b1 end')).toBeLessThan(order.indexOf('a1 end'))
  })
})

describe('unmanned weighbridge lane', () => {
  let agent: TestAgent
  let truckA: string
  let truckB: string

  async function register(cardNumber: string, plateNumber = 'B 9005 SDC') {
    const res = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send({
        cardNumber,
        driverPhoto: DRIVER_PHOTO,
        weighingType: '2X',
        plateNumber,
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

    return res.body.data.id as string
  }

  beforeAll(async () => {
    await resetOperators('lanetest_')
    await prisma.registration.deleteMany({})
    await prisma.controller.deleteMany({})
    await prisma.wbLane.deleteMany({})
    await seedSapMasters()
    await createOperator('lanetest_operator')
    agent = await signIn('lanetest_operator')
    truckA = await register(CARD_A)
    truckB = await register(CARD_B)

    await prisma.controller.createMany({
      data: ['side_a', 'side_b'].map((wbSide) => ({
        controllerIp: '127.0.0.1',
        usage: LANE,
        wbSide,
        isWbController: true,
        gateConfig: wbSide === 'side_a' ? '{"kiosk_reader":2,"capture_reader":5}' : null,
      })),
    })
  })

  beforeEach(() => clearReadings())

  afterAll(async () => {
    await prisma.driverInfraction.deleteMany({})
    await prisma.cctvLog.deleteMany({})
    await prisma.controller.deleteMany({})
    await prisma.wbLane.deleteMany({})
    await resetOperators('lanetest_')
  })

  it('a kiosk tap before the entry barrier is refused', async () => {
    const res = await dataTap(CARD_A)

    expect(res.status).toBe(403)
    expect(res.body.message).toContain('palang masuk')
  })

  it('the entry tap opens the barrier and holds the lane; another truck stays out', async () => {
    const res = await entryTap(CARD_A)

    expect(res.status).toBe(200)

    expect(res.body).toMatchObject({
      outcome: 'opened',
      data: {
        registration_id: truckA,
        wb_usage: LANE,
        wb_side: 'side_a',
      },
    })

    expect(res.body.data.lane_phase).toBeUndefined()

    expect(
      await prisma.wbLane.findUniqueOrThrow({
        where: { lane: LANE },
      }),
    ).toMatchObject({
      phase: 'ENTRY_ALLOWED',
      cardNumber: CARD_A,
    })

    // The kiosk shows the truck's data only after its own first tap.
    expect(lastScreenOf(LANE)).toMatchObject({
      phase: 'ENTRY_ALLOWED',
      journeyId: truckA,
    })

    expect(lastScreenOf(LANE)?.truck).toBeUndefined()

    const busy = await entryTap(CARD_B)

    expect(busy.status).toBe(403)
    expect(busy.body.message).toContain('dipakai truk lain')

    expect(
      await prisma.tapRecord.count({
        where: { registrationId: truckB },
      }),
    ).toBe(0)

    expect((await dataTap(CARD_B)).body.message).toContain('dipakai truk lain')
  })

  it('the capture reader is refused before the data reader', async () => {
    const res = await captureTap(CARD_A)

    expect(res.status).toBe(403)
    expect(res.body.message).toContain('reader data')
    expect(res.body.data.lane_phase).toBe('ENTRY_ALLOWED')
  })

  it('the data reader shows the truck; nothing is weighed', async () => {
    const res = await dataTap(CARD_A)

    expect(res.status).toBe(200)

    expect(res.body).toMatchObject({
      success: true,
      data: {
        lane_phase: 'TAP1_VERIFIED',
        registration_id: truckA,
      },
    })

    expect(await prisma.weighing.count()).toBe(0)
    expect(lastScreenOf(LANE)).toMatchObject({ sameReader: false })
    expect(lastScreenOf(LANE)?.truck?.registrationNumber).toBeTruthy()

    const again = await dataTap(CARD_A)

    expect(again.body.message).toContain('reader timbang')
    expect(await prisma.weighing.count()).toBe(0)
  })

  it('the capture reader refuses a missing, empty or moving weight and keeps the session', async () => {
    const none = await captureTap(CARD_A)

    expect(none.status).toBe(403)
    expect(none.body.message).toContain('tidak terbaca')

    weigh(100)
    expect((await captureTap(CARD_A)).body.message).toContain('belum berada di atas')

    // The kiosk shows why the tap was refused, with the same reader as before.
    expect(lastScreenOf(LANE)).toMatchObject({
      phase: 'TAP1_VERIFIED',
      notice: 'Truk belum berada di atas timbangan.',
      sameReader: false,
    })

    weigh(150_000)
    expect((await captureTap(CARD_A)).body.message).toContain('melebihi batas')

    weigh(30_000)
    noteDamaged(LANE, 'ST,GS,+003#000kg')
    expect((await captureTap(CARD_A)).body.message).toContain('belum stabil')

    weigh(30_000, false)

    const moving = await captureTap(CARD_A)

    expect(moving.body).toMatchObject({
      success: false,
      data: { lane_phase: 'TAP1_VERIFIED' },
    })

    expect(await prisma.weighing.count()).toBe(0)
  })

  it('the capture reader saves the stable weight, not typed, and releases the lane', async () => {
    weigh(30_000)

    const res = await captureTap(CARD_A)

    expect(res.status).toBe(200)

    expect(res.body.data).toMatchObject({
      lane_phase: 'EXIT_AUTHORIZED',
      weighing_number: expect.stringMatching(/^EUK1\d{6}$/),
    })

    const weighing = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: truckA },
      include: { firstWeighedBy: true },
    })

    expect(weighing).toMatchObject({
      status: 'OPEN',
      firstIsManual: false,
      firstWeighbridge: LANE,
    })

    expect(weighing.firstWeightKg.toString()).toBe('30000')

    expect(weighing.firstWeighedBy).toMatchObject({
      username: 'kiosk',
      isActive: false,
    })

    const repeat = await captureTap(CARD_A)

    expect(repeat.body.data.weighing_number).toBe(res.body.data.weighing_number)
    expect(await prisma.weighing.count()).toBe(1)

    expect((await entryTap(CARD_B)).body.message).toContain('dipakai truk lain')

    clearReadings()
    expect((await entryTap(CARD_B)).status).toBe(200)

    expect((await dataTap(CARD_B)).body.data).toMatchObject({
      lane_phase: 'TAP1_VERIFIED',
      registration_id: truckB,
    })
  })

  it('weighs out at wb_out from side B with the same rules as the console', async () => {
    await prisma.wbLane.update({
      where: { lane: LANE },
      data: {
        expiresAt: new Date(Date.now() - 1_000),
      },
    })

    await prisma.registration.update({
      where: { id: truckA },
      data: { stageCode: 'wb_out' },
    })

    expect((await entryTap(CARD_A)).body.data.wb_side).toBe('side_b')
    expect((await dataTap(CARD_A)).body.data.lane_phase).toBe('TAP1_VERIFIED')

    weigh(10_000)

    const res = await captureTap(CARD_A)

    expect(res.status).toBe(200)

    const weighing = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: truckA },
    })

    expect(weighing).toMatchObject({
      status: 'COMPLETED',
      secondIsManual: false,
    })

    expect(weighing.netKg?.toString()).toBe('19900')
  })

  it('an entry that is not followed by a kiosk tap in time must tap at the barrier again', async () => {
    await prisma.wbLane.deleteMany({})
    expect((await entryTap(CARD_B)).status).toBe(200)

    await prisma.wbLane.update({
      where: { lane: LANE },
      data: {
        expiresAt: new Date(Date.now() - 1_000),
      },
    })

    expect((await dataTap(CARD_B)).body.message).toContain('palang masuk')
  })

  it('a timed-out session still keeps the lane while a truck is on the bridge', async () => {
    await prisma.wbLane.deleteMany({})
    expect((await entryTap(CARD_B)).status).toBe(200)

    await prisma.wbLane.update({
      where: { lane: LANE },
      data: {
        expiresAt: new Date(Date.now() - 1_000),
      },
    })

    const truckC = await register(CARD_C)

    weigh(30_000)
    expect((await entryTap(CARD_C)).body.message).toContain('dipakai truk lain')

    clearReadings()
    expect((await entryTap(CARD_C)).status).toBe(200)

    await prisma.registration.update({
      where: { id: truckC },
      data: { status: 'CANCELLED' },
    })
  })

  it('a lane with one kiosk reader takes both kiosk taps on it', async () => {
    await prisma.controller.updateMany({
      where: { wbSide: 'side_a' },
      data: { gateConfig: '{"kiosk_reader":2}' },
    })

    await prisma.wbLane.deleteMany({})
    expect((await entryTap(CARD_B)).status).toBe(200)
    expect((await dataTap(CARD_B)).body.data.lane_phase).toBe('TAP1_VERIFIED')
    expect(lastScreenOf(LANE)).toMatchObject({ sameReader: true })

    weigh(28_000)

    expect((await dataTap(CARD_B)).body.data.lane_phase).toBe('EXIT_AUTHORIZED')
  })

  it('a failed CCTV check keeps the weight and holds the lane until the manager decides', async () => {
    const previous = env.CCTV_ENABLED

    await prisma.controller.updateMany({
      where: { wbSide: 'side_a' },
      data: { gateConfig: '{"kiosk_reader":2,"capture_reader":5}' },
    })

    await prisma.wbLane.deleteMany({})

    const held = await register(CARD_D)
    const following = await register(CARD_E)

    // Both cameras of WB1 see a person on the bridge.
    const streamer = createServer((req, res) => {
      const camera = {
        ready: true,
        stream_healthy: true,
        frame_age_seconds: 0.1,
        people_count: 1,
        detection_log: [
          {
            timestamp: new Date().toISOString(),
            person_count: 1,
          },
        ],
      }

      res.setHeader('content-type', 'application/json')

      res.end(
        req.url === '/health'
          ? JSON.stringify({
              cameras: {
                side_a: camera,
                side_b: camera,
              },
            })
          : '{}',
      )
    })

    await new Promise<void>((done) => streamer.listen(0, '127.0.0.1', done))

    const host = env.CCTV_STREAM_HOST

    env.CCTV_STREAM_HOST = '127.0.0.1'

    await prisma.controller.updateMany({
      where: { usage: LANE },
      data: {
        cctvIp: '10.98.1.1',
        cctvStreamPort: (streamer.address() as AddressInfo).port,
      },
    })

    env.CCTV_ENABLED = 'true'

    try {
      expect((await entryTap(CARD_D)).status).toBe(200)
      expect((await dataTap(CARD_D)).body.data.lane_phase).toBe('TAP1_VERIFIED')

      await vi.waitFor(async () =>
        expect(
          await prisma.cctvLog.count({
            where: {
              registrationId: held,
              sessionStatus: 'running',
            },
          }),
        ).toBe(2),
      )

      weigh(30_000)

      const res = await captureTap(CARD_D)

      expect(res.body.data.lane_phase).toBe('FAULT')
      expect(res.body.message).toContain('manajer')

      expect(
        await prisma.wbLane.findUniqueOrThrow({
          where: { lane: LANE },
        }),
      ).toMatchObject({
        phase: 'CCTV_HOLD',
        registrationId: held,
      })

      expect(
        await prisma.registration.findUniqueOrThrow({
          where: { id: held },
        }),
      ).toMatchObject({
        stageCode: 'wb_in',
        cctvValidation: false,
      })

      // The lane stays held even after the truck is off the indicator.
      clearReadings()
      expect((await entryTap(CARD_E)).body.message).toContain('dipakai truk lain')
      expect((await entryTap(CARD_D)).body.message).toContain('keputusan manajer')
      expect((await captureTap(CARD_D)).body.message).toContain('keputusan manajer')

      await laneService.afterCctvDecision(held, 'approve')

      expect(
        (
          await prisma.wbLane.findUniqueOrThrow({
            where: { lane: LANE },
          })
        ).phase,
      ).toBe('EXIT_AUTHORIZED')

      expect((await entryTap(CARD_E)).status).toBe(200)

      // The cameras start in the background; a log written after the cleanup would block later tests.
      await vi.waitFor(async () =>
        expect(
          await prisma.cctvLog.count({
            where: {
              registrationId: following,
              sessionStatus: 'running',
            },
          }),
        ).toBe(2),
      )
    } finally {
      env.CCTV_ENABLED = previous
      env.CCTV_STREAM_HOST = host

      await prisma.controller.updateMany({
        where: { usage: LANE },
        data: {
          cctvIp: null,
          cctvStreamPort: null,
        },
      })

      await prisma.cctvLog.deleteMany({})
      await new Promise((done) => streamer.close(done))
    }
  })

  /** A truck on the bridge, tapped at the entry barrier and the data reader, ready for the capture reader. */
  async function onBridge(cardNumber: string) {
    expect((await entryTap(cardNumber)).status).toBe(200)
    expect((await dataTap(cardNumber)).body.data.lane_phase).toBe('TAP1_VERIFIED')
  }

  const barrierTap = (cardNo: string) =>
    request(app).post('/api/gate/tap').send({ card_no: cardNo })

  it('the entry barrier opens only on a readable, empty bridge', async () => {
    await prisma.wbLane.deleteMany({})
    await register(CARD_F)

    const unread = await barrierTap(CARD_F)

    expect(unread.status).toBe(403)
    expect(unread.body.message).toContain('tidak terbaca')

    weigh(800)
    expect((await barrierTap(CARD_F)).body.message).toContain('belum kosong')

    weigh(-5_000)
    expect((await barrierTap(CARD_F)).body.message).toContain('tidak di angka nol')

    weigh(0, false)
    expect((await barrierTap(CARD_F)).body.message).toContain('belum stabil')

    weigh(40)
    expect((await barrierTap(CARD_F)).status).toBe(200)
  })

  it('a blacklisted driver or a card held on another lane stays out', async () => {
    await prisma.wbLane.deleteMany({})

    const truckG = await register(CARD_G)

    await prisma.wbLane.create({
      data: {
        lane: 'WB2',
        cardNumber: CARD_G,
        registrationId: truckG,
        phase: 'ENTRY_ALLOWED',
        expiresAt: new Date(Date.now() + 60_000),
      },
    })

    expect((await entryTap(CARD_G)).body.message).toContain('timbangan WB2')

    await prisma.wbLane.deleteMany({
      where: { lane: 'WB2' },
    })

    // Blacklisted after registering, so only the barrier can stop the driver now.
    const infraction = await prisma.driverInfraction.create({
      data: {
        registrationId: truckG,
        licenseNumber: '000815290110',
        driverName: 'AGIL HASAN',
        plateNumber: 'B 9005 SDC',
        gateType: 'IN',
        status: 'blacklisted',
        blacklistedAt: new Date(),
      },
    })

    try {
      const res = await entryTap(CARD_G)

      expect(res.status).toBe(403)
      expect(res.body.message).toContain('diblokir')
    } finally {
      await prisma.driverInfraction.delete({
        where: { id: infraction.id },
      })
    }
  })

  it('a weight read across an indicator drop is not saved', async () => {
    await prisma.wbLane.deleteMany({})

    const truckH = await register(CARD_H)

    await onBridge(CARD_H)

    // The indicator goes quiet for 5 s, then reads again.
    const later = Date.now() + 5_000

    noteFrame(
      LANE,
      {
        kg: 30_000,
        flag: 'stable',
      },
      later,
    )

    noteFrame(
      LANE,
      {
        kg: 30_000,
        flag: 'stable',
      },
      later + 3_000,
    )

    const res = await captureTap(CARD_H)

    expect(res.body.data.lane_phase).toBe('FAULT')
    expect(res.body.message).toContain('terputus')

    expect(
      await prisma.weighing.count({
        where: { registrationId: truckH },
      }),
    ).toBe(0)
  })

  it('a JUL truck over its tare range is held at the kiosk until a security card or a manager ends it', async () => {
    await prisma.wbLane.deleteMany({})

    const plateNumber = 'KB 1234 XY'

    const atConsole = (id: string, step: 'first' | 'second', weightKg: string) =>
      agent.post(`/api/weighbridge/${id}/${step}`).set('Origin', ORIGIN).send({
        weightKg,
        manualReason: 'Riwayat tara',
      })

    // Five earlier trips of the plate leave a tare range of 9,000–9,400 kg.
    for (const [i, tareKg] of ['9000', '9100', '9200', '9300', '9400'].entries()) {
      const id = await register(`78000001${i}0`, plateNumber)

      expect((await atConsole(id, 'first', '20000')).status).toBe(200)

      await prisma.registration.update({
        where: { id },
        data: { stageCode: 'wb_out' },
      })

      expect((await atConsole(id, 'second', tareKg)).status).toBe(200)
    }

    const sale = async (cardNumber: string) => {
      const id = await register(cardNumber, plateNumber)

      await prisma.registrationDo.updateMany({
        where: { registrationId: id },
        data: { transactionCode: 'JUL' },
      })

      return id
    }

    const truckQ = await sale(CARD_Q)
    const truckS = await sale(CARD_S)

    await register(CARD_R)

    await prisma.rfidCard.create({
      data: {
        cardNumber: SECURITY_CARD,
        isSecurityCard: true,
        holderName: 'Budi',
      },
    })

    try {
      const unheld = await captureTap(SECURITY_CARD)

      expect(unheld.status).toBe(403)
      expect(unheld.body.message).toContain('hanya berlaku')

      clearReadings()
      await onBridge(CARD_Q)
      weigh(9_800)

      const held = await captureTap(CARD_Q)

      expect(held.body.data.lane_phase).toBe('FAULT')
      expect(held.body.message).toContain('Over tare')
      expect(held.body.message).toContain('security')

      expect(
        await prisma.wbLane.findUniqueOrThrow({
          where: { lane: LANE },
        }),
      ).toMatchObject({
        phase: 'LIMIT_HOLD',
        registrationId: truckQ,
      })

      expect(
        await prisma.weighing.count({
          where: { registrationId: truckQ },
        }),
      ).toBe(0)

      // Nothing ends the hold but a decision: not the driver's card, not another truck.
      expect((await captureTap(CARD_Q)).body.message).toContain('Over tare')
      clearReadings()
      expect((await entryTap(CARD_R)).body.message).toContain('dipakai truk lain')

      const sentBack = await dataTap(SECURITY_CARD)

      expect(sentBack.status).toBe(200)
      expect(sentBack.body.data.lane_phase).toBe('RELEASED')
      expect(sentBack.body.message).toContain('Budi')

      expect(
        await prisma.weighingHold.findFirstOrThrow({
          where: { registrationId: truckQ },
        }),
      ).toMatchObject({
        status: 'SENT_BACK',
        decidedVia: 'SECURITY_CARD',
        decidedBy: 'Budi (security)',
        securityCardNumber: SECURITY_CARD,
        kioskLane: LANE,
      })

      // Backed off and lighter, the truck weighs in again as usual.
      clearReadings()
      await onBridge(CARD_Q)
      weigh(9_200)
      expect((await captureTap(CARD_Q)).body.data.lane_phase).toBe('EXIT_AUTHORIZED')

      expect(
        await prisma.weighing.findUniqueOrThrow({
          where: { registrationId: truckQ },
        }),
      ).toMatchObject({ isOverTare: false })

      // A manager's approval saves the held weight and opens the exit.
      clearReadings()
      await onBridge(CARD_S)
      weigh(9_900)
      expect((await captureTap(CARD_S)).body.data.lane_phase).toBe('FAULT')

      const hold = await prisma.weighingHold.findFirstOrThrow({
        where: { registrationId: truckS },
      })

      await holdService.decideByManager(hold, 'approve', 'lanetest_manager')

      expect(
        await prisma.wbLane.findUniqueOrThrow({
          where: { lane: LANE },
        }),
      ).toMatchObject({ phase: 'EXIT_AUTHORIZED' })

      const weighing = await prisma.weighing.findUniqueOrThrow({
        where: { registrationId: truckS },
      })

      expect(weighing.firstWeightKg.toString()).toBe('9900')
      expect(weighing.isOverTare).toBe(true)
      expect(weighing.firstIsManual).toBe(false)
    } finally {
      await prisma.rfidCard.deleteMany({
        where: { cardNumber: SECURITY_CARD },
      })
    }
  }, 30_000)

  it('a weigh-out over its DO limit is held at the kiosk until a security card sends the truck back', async () => {
    await prisma.wbLane.deleteMany({})

    const id = await register(CARD_T)

    const first = await agent.post(`/api/weighbridge/${id}/first`).set('Origin', ORIGIN).send({
      weightKg: '10000',
      manualReason: 'Timbang masuk',
    })

    expect(first.status).toBe(200)

    // The loading note plans 5,000 kg and the DO allows 2% over: 5,100 kg at most.
    await prisma.registrationDo.updateMany({
      where: { registrationId: id },
      data: {
        transactionCode: 'JUL',
        loadingNotePlannedKg: '5000',
        overDeliveryPercent: '2',
      },
    })

    await prisma.registration.update({
      where: { id },
      data: { stageCode: 'wb_out' },
    })

    await prisma.rfidCard.create({
      data: {
        cardNumber: SECURITY_CARD,
        isSecurityCard: true,
      },
    })

    try {
      clearReadings()
      await onBridge(CARD_T)
      // 15,300 less the 10,000 tare and the 100 kg deduction: a net of 5,200 kg.
      weigh(15_300)

      const held = await captureTap(CARD_T)

      expect(held.body.data.lane_phase).toBe('FAULT')
      expect(held.body.message).toContain('melebihi batas DO 5.100 kg')
      expect(held.body.message).toContain('kurangi muatan')

      expect(
        await prisma.wbLane.findUniqueOrThrow({
          where: { lane: LANE },
        }),
      ).toMatchObject({ phase: 'LIMIT_HOLD' })

      const hold = await prisma.weighingHold.findFirstOrThrow({
        where: { registrationId: id },
      })

      // Only security ends an over-DO hold; no manager check is opened.
      expect(hold).toMatchObject({
        reason: 'OVER_DO',
        step: 'SECOND',
        managerCheckId: null,
      })

      expect(hold.checkedKg.toString()).toBe('5200')

      expect(
        (
          await prisma.weighing.findUniqueOrThrow({
            where: { registrationId: id },
          })
        ).status,
      ).toBe('OPEN')

      const sentBack = await dataTap(SECURITY_CARD)

      expect(sentBack.body.data.lane_phase).toBe('RELEASED')
      expect(sentBack.body.message).toContain(`Security ${SECURITY_CARD}`)

      // Lighter after unloading the extra, the truck weighs out within its limit.
      clearReadings()
      await onBridge(CARD_T)
      weigh(15_150)
      expect((await captureTap(CARD_T)).body.data.lane_phase).toBe('EXIT_AUTHORIZED')

      const line = await prisma.registrationDo.findFirstOrThrow({
        where: { registrationId: id },
      })

      expect(line.netKg?.toString()).toBe('5050')

      const events = await prisma.journeyEvent.findMany({
        where: {
          registrationId: id,
          event: {
            in: ['WEIGHING_HELD', 'HOLD_DECIDED', 'WEIGHED_OUT'],
          },
        },
        orderBy: { occurredAt: 'asc' },
      })

      expect(events.map((event) => [event.event, event.source, event.actor])).toEqual([
        ['WEIGHING_HELD', 'KIOSK', 'kiosk'],
        ['HOLD_DECIDED', 'KIOSK', `Security ${SECURITY_CARD}`],
        ['WEIGHED_OUT', 'KIOSK', 'kiosk'],
      ])

      // Every tap on the truck's journey: two at the barrier, four kiosk taps and the security card.
      const taps = await prisma.journeyEvent.groupBy({
        by: ['event'],
        where: {
          registrationId: id,
          event: {
            in: ['TAP', 'KIOSK_TAP'],
          },
        },
        _count: { _all: true },
      })

      expect(Object.fromEntries(taps.map((tap) => [tap.event, tap._count._all]))).toEqual({
        TAP: 2,
        KIOSK_TAP: 5,
      })
    } finally {
      await prisma.rfidCard.deleteMany({
        where: { cardNumber: SECURITY_CARD },
      })
    }
  })

  it('a console weight on an unmanned weighbridge needs a reason', async () => {
    const truckJ = await register(CARD_J)

    const weighAtConsole = (body: object) =>
      agent
        .post(`/api/weighbridge/${truckJ}/first`)
        .set('Origin', ORIGIN)
        .send({
          weightKg: '30000',
          ...body,
        })

    expect((await agent.get(`/api/weighbridge/${truckJ}`)).body.data.isUnmannedLane).toBe(true)

    const missing = await weighAtConsole({})

    expect(missing.status).toBe(422)
    expect(missing.body.details.manualReason[0]).toContain('weighs unmanned')

    expect((await weighAtConsole({ manualReason: 'Kiosk mati' })).status).toBe(200)

    expect(
      await prisma.weighing.findUniqueOrThrow({
        where: { registrationId: truckJ },
      }),
    ).toMatchObject({
      firstIsManual: true,
      firstManualReason: 'Kiosk mati',
    })
  })

  it('a failed weighing is not retried by tapping in again while the truck is on the bridge', async () => {
    await prisma.wbLane.deleteMany({})
    await register(CARD_K)
    await onBridge(CARD_K)

    const later = Date.now() + 5_000

    noteFrame(
      LANE,
      {
        kg: 30_000,
        flag: 'stable',
      },
      later,
    )

    noteFrame(
      LANE,
      {
        kg: 30_000,
        flag: 'stable',
      },
      later + 3_000,
    )

    expect((await captureTap(CARD_K)).body.data.lane_phase).toBe('FAULT')

    const again = await entryTap(CARD_K)

    expect(again.status).toBe(403)
    expect(again.body.message).toContain('Hubungi petugas')

    // Off the bridge and back on, the truck starts a new weighing.
    clearReadings()
    expect((await entryTap(CARD_K)).status).toBe(200)
  })

  it('a truck tapping in again on a timed-out session keeps its first entry time', async () => {
    await prisma.wbLane.deleteMany({})
    await register(CARD_L)
    expect((await entryTap(CARD_L)).status).toBe(200)

    const entered = await prisma.wbLane.findUniqueOrThrow({
      where: { lane: LANE },
    })

    await prisma.wbLane.update({
      where: { lane: LANE },
      data: {
        expiresAt: new Date(Date.now() - 1_000),
      },
    })

    weigh(30_000)
    expect((await entryTap(CARD_L)).status).toBe(200)

    expect(
      (
        await prisma.wbLane.findUniqueOrThrow({
          where: { lane: LANE },
        })
      ).tap1At,
    ).toEqual(entered.tap1At)
  })

  it('a CCTV hold of a truck that no longer waits for a manager frees the lane', async () => {
    await prisma.wbLane.deleteMany({})

    const truckM = await register(CARD_M)

    await register(CARD_N)

    await prisma.registration.update({
      where: { id: truckM },
      data: { cctvValidation: false },
    })

    await prisma.wbLane.create({
      data: {
        lane: LANE,
        phase: 'CCTV_HOLD',
        registrationId: truckM,
        cardNumber: CARD_M,
        step: 'FIRST',
      },
    })

    clearReadings()
    expect((await entryTap(CARD_N)).body.message).toContain('dipakai truk lain')

    await prisma.registration.update({
      where: { id: truckM },
      data: { status: 'CANCELLED' },
    })

    expect((await entryTap(CARD_N)).status).toBe(200)
  })

  it('a lane is unmanned when any board of the weighbridge has the kiosk reader', async () => {
    await prisma.wbLane.deleteMany({})
    await register(CARD_O)

    await prisma.controller.updateMany({
      where: { wbSide: 'side_a' },
      data: { gateConfig: null },
    })

    await prisma.controller.updateMany({
      where: { wbSide: 'side_b' },
      data: { gateConfig: '{"kiosk_reader":2,"capture_reader":5}' },
    })

    try {
      const [sideA, ...rest] = barriersOf(await loadControllers(), LANE, 'side_a')

      if (!sideA) throw new Error('WB1 side A is missing')

      weigh(0)

      // The side A board alone, as when each side has its own controller.
      const tapped = await gateHandlers.onTap({
        controllers: [sideA, ...rest],
        cardNumber: CARD_O,
        source: 'controller',
        reader: null,
        open: () => 'not_connected',
      })

      expect(tapped.outcome).toBe('opened')

      expect(
        await prisma.wbLane.findUniqueOrThrow({
          where: { lane: LANE },
        }),
      ).toMatchObject({
        phase: 'ENTRY_ALLOWED',
        cardNumber: CARD_O,
      })
    } finally {
      await prisma.controller.updateMany({
        where: { wbSide: 'side_a' },
        data: { gateConfig: '{"kiosk_reader":2,"capture_reader":5}' },
      })

      await prisma.controller.updateMany({
        where: { wbSide: 'side_b' },
        data: { gateConfig: null },
      })
    }
  })

  it('the USB reader of a kiosk PC takes both kiosk taps and never opens the entry barrier', async () => {
    await prisma.wbLane.deleteMany({})

    const truck = await register(CARD_USB)
    const before = await prisma.controller.findMany()

    const board = (usage: string, wbSide: string, gateConfig: string | null) => ({
      controllerIp: `10.9.0.${wbSide === 'side_a' ? 1 : 2}`,
      usage,
      wbSide,
      isWbController: true,
      gateConfig,
    })

    const usbTap = () => request(app).post('/api/gate/tap').send({ card_no: CARD_USB })

    await prisma.controller.deleteMany({})

    await prisma.controller.createMany({
      data: [board(LANE, 'side_a', '{"kiosk_ip":"127.0.0.1"}'), board(LANE, 'side_b', null)],
    })

    try {
      weigh(0)

      const since = new Date(Date.now() - 1_000)
      const early = await usbTap()

      expect(early.status).toBe(403)
      expect(early.body.message).toContain('palang masuk')

      await vi.waitFor(async () =>
        expect(
          await prisma.controllerEvent.count({
            where: {
              eventType: 'kiosk_tap_rejected',
              controllerIp: '10.9.0.1',
              detail: { contains: CARD_USB },
              createdAt: { gte: since },
            },
          }),
        ).toBeGreaterThan(0),
      )

      expect(
        await prisma.wbLane.count({
          where: { cardNumber: CARD_USB },
        }),
      ).toBe(0)

      const tapped = await gateHandlers.onTap({
        controllers: barriersOf(await loadControllers(), LANE, 'side_a') as never,
        cardNumber: CARD_USB,
        source: 'controller',
        reader: null,
        open: () => 'not_connected',
      })

      expect(tapped.outcome).toBe('opened')
      expect((await usbTap()).body.data.lane_phase).toBe('TAP1_VERIFIED')

      weigh(30_010)
      expect((await usbTap()).status).toBe(200)

      const saved = await prisma.weighing.findUniqueOrThrow({
        where: { registrationId: truck },
      })

      expect(saved.firstWeightKg.toString()).toBe('30010')

      // One PC for two weighbridges is refused.
      await prisma.controller.create({
        data: board('WB2', 'side_a', '{"kiosk_ip":"127.0.0.1"}'),
      })

      expect((await usbTap()).status).toBe(409)
    } finally {
      await prisma.controller.deleteMany({})

      await prisma.controller.createMany({
        data: before.map(({ id: _id, ...row }) => row),
      })

      await prisma.wbLane.deleteMany({})
    }
  })

  it('a security card on an open session cancels it before the weight and opens the entry barrier', async () => {
    await prisma.wbLane.deleteMany({})

    const card = '7800000021'
    const id = await register(card)

    await prisma.rfidCard.create({
      data: {
        cardNumber: SECURITY_CARD,
        isSecurityCard: true,
        holderName: 'Budi',
      },
    })

    try {
      clearReadings()
      await onBridge(card)

      const cancelled = await dataTap(SECURITY_CARD)

      expect(cancelled.status).toBe(200)
      expect(cancelled.body.data.lane_phase).toBe('RELEASED')
      expect(cancelled.body.message).toContain('Dibatalkan oleh Budi (security)')

      expect(
        await prisma.wbLane.findUniqueOrThrow({
          where: { lane: LANE },
        }),
      ).toMatchObject({ phase: 'RELEASED' })

      expect(
        await prisma.weighing.count({
          where: { registrationId: id },
        }),
      ).toBe(0)

      // The trip goes on: the truck can tap in again and be weighed.
      clearReadings()
      await onBridge(card)
    } finally {
      await prisma.rfidCard.deleteMany({
        where: { cardNumber: SECURITY_CARD },
      })
    }
  })

  it('a security card still lets a truck out after its session timed out or failed', async () => {
    await prisma.wbLane.deleteMany({})

    const card = '7800000022'
    const id = await register(card)

    const lapse = (phase: string) =>
      prisma.wbLane.update({
        where: { lane: LANE },
        data: {
          phase,
          expiresAt: new Date(Date.now() - 1_000),
        },
      })

    await prisma.rfidCard.create({
      data: {
        cardNumber: SECURITY_CARD,
        isSecurityCard: true,
        holderName: 'Budi',
      },
    })

    try {
      for (const phase of ['TAP1_VERIFIED', 'FAULT']) {
        clearReadings()
        await onBridge(card)
        await lapse(phase)

        // The truck already left: the card opens nothing.
        weigh(0)
        expect((await dataTap(SECURITY_CARD)).status).toBe(403)

        weigh(20_000)

        const released = await dataTap(SECURITY_CARD)

        expect(released.body.data.lane_phase).toBe('RELEASED')
        // No controller is connected here, so the kiosk must not claim that the barrier opened.
        expect(released.body.message).toContain('belum terbuka')

        // The card tries the barrier again while the truck is still there.
        expect((await dataTap(SECURITY_CARD)).body.data.lane_phase).toBe('RELEASED')
      }

      // Weighed at the console after the fault: there is nothing left to cancel.
      clearReadings()
      await onBridge(card)

      const weighed = await agent.post(`/api/weighbridge/${id}/first`).set('Origin', ORIGIN).send({
        weightKg: '20000',
        manualReason: 'Kiosk gagal',
      })

      expect(weighed.status).toBe(200)
      await lapse('FAULT')
      weigh(20_000)
      expect((await dataTap(SECURITY_CARD)).status).toBe(403)
    } finally {
      await prisma.rfidCard.deleteMany({
        where: { cardNumber: SECURITY_CARD },
      })
    }
  }, 30_000)

  it('cancelling a truck on the bridge frees its lane and sends it back, held or not', async () => {
    await createOperator('lanetest_admin', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin')

    for (const [card, phase] of [
      ['7800000023', 'TAP1_VERIFIED'],
      ['7800000024', 'LIMIT_HOLD'],
    ] as const) {
      await prisma.wbLane.deleteMany({})

      const id = await register(card)

      clearReadings()
      await onBridge(card)

      await prisma.wbLane.update({
        where: { lane: LANE },
        data: { phase },
      })

      const cancelled = await admin
        .post(`/api/weighbridge/${id}/cancel`)
        .set('Origin', ORIGIN)
        .send({ reason: 'SALAH TRUK' })

      expect(cancelled.status).toBe(200)

      expect(
        await prisma.wbLane.findUniqueOrThrow({
          where: { lane: LANE },
        }),
      ).toMatchObject({ phase: 'RELEASED' })

      expect(lastScreenOf(LANE)).toMatchObject({
        phase: 'FAULT',
        journeyId: id,
        message: expect.stringContaining('Truk dibatalkan'),
      })

      expect((await trucksOnWeighbridges()).filter((truck) => truck.usage === LANE)).toEqual([])
    }
  }, 30_000)

  it('a truck cancelled while its weight is recorded never gets the exit', async () => {
    await createOperator('lanetest_admin2', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin2')

    for (const [card, saved] of [
      ['7800000026', false],
      ['7800000027', true],
    ] as const) {
      await prisma.wbLane.deleteMany({})

      const id = await register(card)

      clearReadings()
      await onBridge(card)
      weigh(20_000)

      const cancel = async () => {
        const res = await admin
          .post(`/api/weighbridge/${id}/cancel`)
          .set('Origin', ORIGIN)
          .send({ reason: 'SALAH TRUK' })

        expect(res.status).toBe(200)
      }

      const check = cctvService.checkWeighing
      const record = journeyService.record

      // Before the weight is saved (during the CCTV check), then right after it.
      const during = saved
        ? vi.spyOn(journeyService, 'record').mockImplementation(async (event) => {
            if (event.event === 'WEIGHED_IN') await cancel()

            return record(event)
          })
        : vi.spyOn(cctvService, 'checkWeighing').mockImplementation(async (...args) => {
            await cancel()

            return check(...args)
          })

      const tapped = await captureTap(card)

      during.mockRestore()

      expect(tapped.status).toBe(403)
      expect(tapped.body.message).toContain('Truk dibatalkan')

      expect(
        await prisma.wbLane.findUniqueOrThrow({
          where: { lane: LANE },
        }),
      ).toMatchObject({ phase: 'RELEASED' })

      expect(lastScreenOf(LANE)?.message).toContain('Truk dibatalkan')
    }
  }, 30_000)

  it('the entry reader leaves a weight being recorded alone, so the exit still opens', async () => {
    await prisma.wbLane.deleteMany({})

    const card = '7800000028'

    await register(card)
    clearReadings()
    await onBridge(card)
    weigh(20_000)

    const check = cctvService.checkWeighing

    const during = vi.spyOn(cctvService, 'checkWeighing').mockImplementation(async (...args) => {
      const again = await entryTap(card)

      expect(again.status).toBe(403)
      expect(again.body.message).toContain('sedang direkam')

      return check(...args)
    })

    const tapped = await captureTap(card)

    during.mockRestore()

    expect(tapped.body.data.lane_phase).toBe('EXIT_AUTHORIZED')
  })

  it('a security card frees a truck whose recording stopped halfway, not one still recording', async () => {
    await prisma.wbLane.deleteMany({})

    const card = '7800000029'

    await register(card)

    await prisma.rfidCard.create({
      data: {
        cardNumber: SECURITY_CARD,
        isSecurityCard: true,
      },
    })

    try {
      clearReadings()
      await onBridge(card)
      weigh(20_000)

      const captured = (updatedAt: Date) =>
        prisma.wbLane.update({
          where: { lane: LANE },
          data: {
            phase: 'CAPTURED',
            updatedAt,
          },
        })

      await captured(new Date())
      expect((await dataTap(SECURITY_CARD)).status).toBe(403)

      await captured(new Date(Date.now() - 61_000))
      expect((await dataTap(SECURITY_CARD)).body.data.lane_phase).toBe('RELEASED')
    } finally {
      await prisma.rfidCard.deleteMany({
        where: { cardNumber: SECURITY_CARD },
      })
    }
  })

  it('a cancel during a refused capture keeps the back-off screen', async () => {
    await createOperator('lanetest_admin3', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin3')

    await prisma.wbLane.deleteMany({})

    const card = '7800000030'
    const id = await register(card)

    clearReadings()
    await onBridge(card)
    weigh(20_000, false)

    const move = laneRepository.move

    const during = vi.spyOn(laneRepository, 'move').mockImplementation(async (...args) => {
      if (args[3] === 'TAP1_VERIFIED')
        await admin
          .post(`/api/weighbridge/${id}/cancel`)
          .set('Origin', ORIGIN)
          .send({ reason: 'SALAH TRUK' })

      return move(...args)
    })

    const tapped = await captureTap(card)

    during.mockRestore()

    expect(tapped.body.message).toContain('Truk dibatalkan')

    expect(lastScreenOf(LANE)).toMatchObject({
      phase: 'FAULT',
      message: expect.stringContaining('Truk dibatalkan'),
    })
  })

  it('cancelling a truck weighed at the console after a fault opens nothing behind the next one', async () => {
    await createOperator('lanetest_admin4', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin4')

    await prisma.wbLane.deleteMany({})

    const card = '7800000031'
    const id = await register(card)

    clearReadings()
    await onBridge(card)

    const weighed = await agent.post(`/api/weighbridge/${id}/first`).set('Origin', ORIGIN).send({
      weightKg: '20000',
      manualReason: 'Kiosk gagal',
    })

    expect(weighed.status).toBe(200)

    await prisma.wbLane.update({
      where: { lane: LANE },
      data: {
        phase: 'FAULT',
        expiresAt: new Date(Date.now() - 1_000),
      },
    })

    // Another vehicle stands on the bridge now.
    weigh(15_000)

    const before = lastScreenOf(LANE)

    const cancelled = await admin
      .post(`/api/weighbridge/${id}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reason: 'SALAH TRUK' })

    expect(cancelled.status).toBe(200)
    expect(lastScreenOf(LANE)).toBe(before)
    // The load could still be this truck, so the admin is asked to look.
    expect(cancelled.body.data.needsLaneCheck).toBe(true)
  })

  it('a cancel while an over-tare approval fails its CCTV check keeps the back-off screen', async () => {
    await createOperator('lanetest_admin5', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin5')

    await prisma.wbLane.deleteMany({})

    const card = '7800000032'
    const id = await register(card)

    clearReadings()
    await onBridge(card)

    await prisma.wbLane.update({
      where: { lane: LANE },
      data: {
        phase: 'LIMIT_HOLD',
        expiresAt: null,
      },
    })

    const operator = await prisma.user.findFirstOrThrow({
      where: { username: 'lanetest_operator' },
    })

    const hold = await prisma.weighingHold.create({
      data: {
        registrationId: id,
        step: 'FIRST',
        reason: 'OVER_TARE',
        weighbridge: LANE,
        kioskLane: LANE,
        weightKg: 9_800,
        checkedKg: 9_800,
        message: 'Over tare',
        header: '{}',
        operatorId: operator.id,
        capturedAt: new Date(),
        managerCheckId: 'lanetest-over-tare',
      },
    })

    const approving = vi.spyOn(weighbridgeService, 'firstFromHold').mockImplementation(async () => {
      const res = await admin
        .post(`/api/weighbridge/${id}/cancel`)
        .set('Origin', ORIGIN)
        .send({ reason: 'SALAH TRUK' })

      expect(res.status).toBe(200)

      return {
        registrationId: id,
        registrationNumber: 'GP',
        weighingNumber: 'W1',
        step: 'FIRST',
        netKg: null,
        isOverTare: true,
        stageCode: 'wb_in',
        cctvMessage: 'CCTV gagal',
      }
    })

    await holdService.decideByManager(hold, 'approve', 'lanetest_manager')
    approving.mockRestore()

    expect(lastScreenOf(LANE)?.held).toBeUndefined()
    expect(lastScreenOf(LANE)?.message).toContain('Truk dibatalkan')
  })

  it('cancelling a truck held on one weighbridge ignores its old failed lane on another', async () => {
    await createOperator('lanetest_admin6', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin6')

    await prisma.wbLane.deleteMany({})

    const card = '7800000033'
    const id = await register(card)

    // The other rows sort before and after WB1, so neither order may win by luck.
    await prisma.wbLane.createMany({
      data: ['WB0', 'WB2'].map((lane) => ({
        lane,
        phase: 'FAULT',
        registrationId: id,
        cardNumber: card,
        step: 'FIRST',
        expiresAt: new Date(Date.now() - 1_000),
      })),
    })

    await prisma.wbLane.create({
      data: {
        lane: LANE,
        phase: 'LIMIT_HOLD',
        registrationId: id,
        cardNumber: card,
        step: 'FIRST',
      },
    })

    clearReadings()

    const cancelled = await admin
      .post(`/api/weighbridge/${id}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reason: 'SALAH TRUK' })

    expect(cancelled.status).toBe(200)

    expect(
      await prisma.wbLane.findMany({
        orderBy: { lane: 'asc' },
        select: {
          lane: true,
          phase: true,
        },
      }),
    ).toEqual([
      {
        lane: 'WB0',
        phase: 'FAULT',
      },
      {
        lane: LANE,
        phase: 'RELEASED',
      },
      {
        lane: 'WB2',
        phase: 'FAULT',
      },
    ])
  })

  it('a manager reject after a cancel leaves the truck cancelled and its card alone', async () => {
    await createOperator('lanetest_admin7', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin7')

    await prisma.wbLane.deleteMany({})

    const card = '7800000034'
    const id = await register(card)

    const operator = await prisma.user.findFirstOrThrow({
      where: { username: 'lanetest_operator' },
    })

    const { flowCode, stageCode } = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    const check = await prisma.managerCheck.create({
      data: {
        registrationId: id,
        flowCode,
        stageCode,
      },
    })

    const hold = await prisma.weighingHold.create({
      data: {
        registrationId: id,
        step: 'FIRST',
        reason: 'OVER_TARE',
        weighbridge: LANE,
        kioskLane: LANE,
        weightKg: 9_800,
        checkedKg: 9_800,
        message: 'Over tare',
        header: '{}',
        operatorId: operator.id,
        capturedAt: new Date(),
        managerCheckId: check.id,
      },
    })

    const decide = holdRepository.decide

    // The cancel lands after the decision is saved, and the card goes to another truck at once.
    const deciding = vi.spyOn(holdRepository, 'decide').mockImplementation(async (...args) => {
      const decided = await decide(...args)

      const res = await admin
        .post(`/api/weighbridge/${id}/cancel`)
        .set('Origin', ORIGIN)
        .send({ reason: 'SALAH TRUK' })

      expect(res.status).toBe(200)
      await register(card)

      return decided
    })

    const cardOf = () =>
      prisma.rfidCard.findUnique({
        where: { cardNumber: card },
        select: { updatedBy: true },
      })

    await expect(holdService.decideByManager(hold, 'reject', 'lanetest_manager')).rejects.toThrow(
      'already cancelled',
    )

    deciding.mockRestore()

    expect((await cardOf())?.updatedBy).not.toBe('lanetest_manager')

    expect(
      await prisma.registration.findUniqueOrThrow({
        where: { id },
      }),
    ).toMatchObject({ status: 'CANCELLED' })

    expect(
      await prisma.weighingHold.findUniqueOrThrow({
        where: { id: hold.id },
      }),
    ).toMatchObject({ status: 'CANCELLED' })
  })

  it('without an indicator reading a cancel leaves the barrier to a security card on the spot', async () => {
    await createOperator('lanetest_admin8', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin8')

    await prisma.wbLane.deleteMany({})

    const card = '7800000035'
    const id = await register(card)

    await prisma.rfidCard.create({
      data: {
        cardNumber: SECURITY_CARD,
        isSecurityCard: true,
      },
    })

    const lapse = () =>
      prisma.wbLane.update({
        where: { lane: LANE },
        data: {
          phase: 'FAULT',
          expiresAt: new Date(Date.now() - 1_000),
        },
      })

    try {
      clearReadings()
      await onBridge(card)
      await lapse()
      clearReadings()
      expect((await dataTap(SECURITY_CARD)).body.data.lane_phase).toBe('RELEASED')

      await onBridge(card)
      await lapse()
      clearReadings()

      const cancelled = await admin
        .post(`/api/weighbridge/${id}/cancel`)
        .set('Origin', ORIGIN)
        .send({ reason: 'SALAH TRUK' })

      expect(cancelled.status).toBe(200)
      expect(lastScreenOf(LANE)?.message).toContain('Timbangan tidak terbaca')

      expect(
        await prisma.wbLane.findUniqueOrThrow({
          where: { lane: LANE },
        }),
      ).toMatchObject({ phase: 'FAULT' })

      expect((await dataTap(SECURITY_CARD)).body.data.lane_phase).toBe('RELEASED')
    } finally {
      await prisma.rfidCard.deleteMany({
        where: { cardNumber: SECURITY_CARD },
      })
    }
  })

  it('a security card closes the hold a stopped recording left, and only on its own lane', async () => {
    await prisma.wbLane.deleteMany({})

    const card = '7800000036'
    const id = await register(card)

    await prisma.rfidCard.create({
      data: {
        cardNumber: SECURITY_CARD,
        isSecurityCard: true,
      },
    })

    const operator = await prisma.user.findFirstOrThrow({
      where: { username: 'lanetest_operator' },
    })

    // The truck also holds a manned weighbridge, which this kiosk must leave alone.
    const release = vi.spyOn(gateRepository, 'releaseTap').mockResolvedValue(undefined as never)

    const holders = vi.spyOn(gateRepository, 'findTrucksOnWeighbridges').mockResolvedValue([
      {
        registrationId: id,
        usage: 'WB5',
        tapId: 'lanetest-tap',
      },
    ] as never)

    try {
      for (const [kioskLane, status] of [
        ['WB2', 'PENDING'],
        [LANE, 'SENT_BACK'],
      ] as const) {
        clearReadings()
        await prisma.wbLane.deleteMany({})
        await onBridge(card)

        const hold = await prisma.weighingHold.create({
          data: {
            registrationId: id,
            step: 'FIRST',
            reason: 'OVER_TARE',
            weighbridge: kioskLane,
            kioskLane,
            weightKg: 9_800,
            checkedKg: 9_800,
            message: 'Over tare',
            header: '{}',
            operatorId: operator.id,
            capturedAt: new Date(),
            managerCheckId: `lanetest-left-${kioskLane}`,
          },
        })

        await prisma.wbLane.update({
          where: { lane: LANE },
          data: {
            phase: 'CAPTURED',
            updatedAt: new Date(Date.now() - 61_000),
          },
        })

        weigh(20_000)
        expect((await dataTap(SECURITY_CARD)).body.data.lane_phase).toBe('RELEASED')

        expect(
          await prisma.weighingHold.findUniqueOrThrow({
            where: { id: hold.id },
          }),
        ).toMatchObject({ status })

        await prisma.weighingHold.delete({
          where: { id: hold.id },
        })
      }

      expect(release).not.toHaveBeenCalled()
    } finally {
      release.mockRestore()
      holders.mockRestore()

      await prisma.rfidCard.deleteMany({
        where: { cardNumber: SECURITY_CARD },
      })
    }
  })

  it('a weight held just after a cancel leaves no hold or manager check behind', async () => {
    await createOperator('lanetest_admin9', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin9')

    const id = await register('7800000037')

    const { flowCode, stageCode } = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    const operator = await prisma.user.findFirstOrThrow({
      where: { username: 'lanetest_operator' },
    })

    const cancelled = await admin
      .post(`/api/weighbridge/${id}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reason: 'SALAH TRUK' })

    expect(cancelled.status).toBe(200)

    await expect(
      holdRepository.create(
        {
          registrationId: id,
          step: 'FIRST',
          reason: 'OVER_TARE',
          weighbridge: LANE,
          kioskLane: LANE,
          operatorId: operator.id,
          manualReason: null,
          weightKg: new Prisma.Decimal(9_800),
          checkedKg: new Prisma.Decimal(9_800),
          limitMinKg: null,
          limitMaxKg: null,
          message: 'Over tare',
          header: '{}',
          capturedAt: new Date(),
        },
        {
          flowCode,
          stageCode,
          cycleCount: 1,
          retryCounter: 0,
        },
      ),
    ).rejects.toThrow('already cancelled')

    expect(
      await prisma.weighingHold.count({
        where: { registrationId: id },
      }),
    ).toBe(0)

    expect(
      await prisma.managerCheck.count({
        where: { registrationId: id },
      }),
    ).toBe(0)
  })

  it('a cancel during the first kiosk tap keeps the back-off screen, also after a while', async () => {
    await createOperator('lanetest_admin10', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin10')

    await prisma.wbLane.deleteMany({})

    const card = '7800000038'
    const id = await register(card)

    clearReadings()
    expect((await entryTap(card)).status).toBe(200)
    weigh(20_000)

    const find = gateRepository.findActiveRegistration

    const during = vi.spyOn(gateRepository, 'findActiveRegistration').mockImplementation((async (
      ...args: Parameters<typeof find>
    ) => {
      await admin
        .post(`/api/weighbridge/${id}/cancel`)
        .set('Origin', ORIGIN)
        .send({ reason: 'SALAH TRUK' })

      return find(...args)
    }) as typeof find)

    const tapped = await dataTap(card)

    during.mockRestore()

    expect(tapped.body.message).toContain('Truk dibatalkan')

    // The barrier did not open, so a kiosk that connects much later still asks for help.
    const shown = lastScreenOf(LANE)

    expect(shown).toMatchObject({
      message: expect.stringContaining('Truk dibatalkan'),
      needsHelp: true,
    })

    publishScreen({
      ...shown!,
      at: new Date(Date.now() - 60_000).toISOString(),
    })

    expect((await laneService.screenOf(LANE)).message).toContain('Truk dibatalkan')
  })

  it('a cancel whose weighbridge cannot be freed is still reported as cancelled', async () => {
    await createOperator('lanetest_admin11', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin11')

    await prisma.wbLane.deleteMany({})

    const id = await register('7800000039')
    const failing = vi.spyOn(laneRepository, 'lanesOf').mockRejectedValue(new Error('db down'))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const cancelled = await admin
      .post(`/api/weighbridge/${id}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reason: 'SALAH TRUK' })

    failing.mockRestore()

    expect(logged).toHaveBeenCalledOnce()
    logged.mockRestore()

    expect(cancelled.status).toBe(200)
    expect(cancelled.body.data.needsLaneCheck).toBe(true)
  })

  it('a weight held after security already sent the truck off leaves no pending hold', async () => {
    await prisma.wbLane.deleteMany({})

    const card = '7800000040'
    const id = await register(card)

    clearReadings()
    await onBridge(card)
    weigh(20_000)

    const operator = await prisma.user.findFirstOrThrow({
      where: { username: 'lanetest_operator' },
    })

    const { flowCode, stageCode } = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    const check = await prisma.managerCheck.create({
      data: {
        registrationId: id,
        flowCode,
        stageCode,
      },
    })

    const saving = vi.spyOn(weighbridgeService, 'first').mockImplementation(async () => {
      const hold = await prisma.weighingHold.create({
        data: {
          registrationId: id,
          step: 'FIRST',
          reason: 'OVER_DO',
          weighbridge: LANE,
          kioskLane: LANE,
          weightKg: 20_000,
          checkedKg: 20_000,
          message: 'Over DO',
          header: '{}',
          operatorId: operator.id,
          capturedAt: new Date(),
          managerCheckId: check.id,
        },
      })

      await laneRepository.endSession(LANE, id, 'CAPTURED', 'Dibatalkan oleh Budi (security).')

      throw new WeighingHeldError(hold)
    })

    const tapped = await captureTap(card)

    saving.mockRestore()

    expect(tapped.body.message).toContain('Dibatalkan oleh Budi')

    expect(
      await prisma.weighingHold.findFirstOrThrow({
        where: { registrationId: id },
      }),
    ).toMatchObject({ status: 'SENT_BACK' })
  })

  describe.each(['the console', 'the manager app'])('a truck cancelled from %s', (from) => {
    const ender = from === 'the console' ? 'lanetest_ender1' : 'lanetest_ender2'
    let admin: TestAgent

    beforeAll(async () => {
      await createOperator(ender, { role: 'ADMIN' })
      admin = await signIn(ender)
    })

    it.each([
      'none',
      'ENTRY_ALLOWED',
      'TAP1_VERIFIED',
      'CAPTURED',
      'COMMITTED',
      'EXIT_AUTHORIZED',
      'FAULT',
      'CCTV_HOLD',
      'LIMIT_HOLD',
    ])('leaves nothing behind when its lane is %s', async (phase) => {
      await prisma.wbLane.deleteMany({})

      const card = '7800000041'
      const id = await register(card)

      clearReadings()

      if (phase !== 'none') {
        await onBridge(card)
        weigh(20_000)

        await prisma.wbLane.update({
          where: { lane: LANE },
          data: {
            phase,
            ...(phase === 'FAULT'
              ? {
                  expiresAt: new Date(Date.now() - 1_000),
                }
              : {}),
          },
        })
      }

      // Weighed, but the exit barrier did not open: the truck is shut in.
      if (phase === 'EXIT_AUTHORIZED') {
        const weighed = await agent
          .post(`/api/weighbridge/${id}/first`)
          .set('Origin', ORIGIN)
          .send({
            weightKg: '20000',
            manualReason: 'Kiosk gagal',
          })

        expect(weighed.status).toBe(200)

        await prisma.wbLane.update({
          where: { lane: LANE },
          data: {
            expiresAt: new Date(),
          },
        })

        publishScreen({
          laneId: LANE,
          phase: 'EXIT_AUTHORIZED',
          journeyId: id,
          needsHelp: true,
          message: 'Palang keluar belum terbuka.',
          at: new Date().toISOString(),
        })
      }

      const registration = await prisma.registration.update({
        where: { id },
        data: phase === 'CCTV_HOLD' ? { cctvValidation: false } : {},
      })

      const check = await prisma.managerCheck.create({
        data: {
          registrationId: id,
          flowCode: registration.flowCode,
          stageCode: registration.stageCode,
        },
      })

      if (phase === 'LIMIT_HOLD') {
        const operator = await prisma.user.findFirstOrThrow({
          where: { username: 'lanetest_operator' },
        })

        await prisma.weighingHold.create({
          data: {
            registrationId: id,
            step: 'FIRST',
            reason: 'OVER_TARE',
            weighbridge: LANE,
            kioskLane: LANE,
            weightKg: 9_800,
            checkedKg: 9_800,
            message: 'Over tare',
            header: '{}',
            operatorId: operator.id,
            capturedAt: new Date(),
            managerCheckId: check.id,
          },
        })
      }

      if (from === 'the console') {
        const res = await admin
          .post(`/api/weighbridge/${id}/cancel`)
          .set('Origin', ORIGIN)
          .send({ reason: 'SALAH TRUK' })

        expect(res.status).toBe(200)
        // No controller is connected here, so a truck on the bridge cannot be let off.
        expect(res.body.data.needsLaneCheck).toBe(phase !== 'none')
      } else {
        const asked = await prisma.cancelRequest.create({
          data: {
            registrationId: id,
            fromStatus: 'ACTIVE',
            fromStageCode: registration.stageCode,
            reason: 'SALAH TRUK',
          },
        })

        const user = await prisma.user.findFirstOrThrow({
          where: { username: ender },
        })

        const res = await managerService.decideCancelRequest(
          {
            ...manager,
            id: user.id,
          },
          asked.id,
          'approve',
        )

        expect(res.message.includes('Timbangan belum bebas')).toBe(phase !== 'none')
      }

      expect(
        await prisma.weighingHold.count({
          where: {
            registrationId: id,
            status: 'PENDING',
          },
        }),
      ).toBe(0)

      expect(
        await prisma.managerCheck.count({
          where: {
            registrationId: id,
            checkStatus: 'PENDING',
          },
        }),
      ).toBe(0)

      if (phase !== 'none') {
        expect((await laneRepository.lane(LANE))?.phase).toBe('RELEASED')
        expect(lastScreenOf(LANE)?.message).toContain('Truk dibatalkan')
      }

      // The card already belongs to the next truck when a late decision on the old one comes in.
      const next = await register(card)

      for (const decision of ['approve', 'reject'] as const) {
        await expect(managerService.cctvOverride(manager, id, decision)).rejects.toMatchObject({
          statusCode: 422,
        })

        await expect(
          managerService.decideManagerCheck(manager, check.id, decision),
        ).rejects.toMatchObject({ statusCode: 422 })
      }

      expect(
        await prisma.registration.findUniqueOrThrow({
          where: { id },
        }),
      ).toMatchObject({ status: 'CANCELLED' })

      // The bridge takes the next truck once it is empty.
      clearReadings()
      weigh(0)
      expect((await entryTap(card)).status).toBe(200)

      await prisma.registration.update({
        where: { id: next },
        data: { status: 'CANCELLED' },
      })
    })
  })

  it('cancelling a truck on a manned weighbridge opens behind it, unless that bridge reads empty', async () => {
    await createOperator('lanetest_admin12', { role: 'ADMIN' })
    const admin = await signIn('lanetest_admin12')

    await prisma.wbLane.deleteMany({})

    for (const [kg, needsLaneCheck] of [
      [20_000, true],
      [0, false],
    ] as const) {
      const id = await register('7800000043')

      clearReadings()

      for (const at of [Date.now() - 2_500, Date.now()])
        noteFrame(
          'WB5',
          {
            kg,
            flag: 'stable',
          },
          at,
        )

      const holders = vi.spyOn(gateRepository, 'findTrucksOnWeighbridges').mockResolvedValue([
        {
          registrationId: id,
          usage: 'WB5',
          tapId: 'lanetest-tap',
          stageCode: 'wb_in',
        },
      ] as never)

      const res = await admin
        .post(`/api/weighbridge/${id}/cancel`)
        .set('Origin', ORIGIN)
        .send({ reason: 'SALAH TRUK' })

      holders.mockRestore()

      expect(res.status).toBe(200)
      expect(res.body.data.needsLaneCheck).toBe(needsLaneCheck)
    }
  })

  it('a manager reject without a CCTV hold also sends the truck off its lane', async () => {
    await prisma.wbLane.deleteMany({})

    const card = '7800000044'
    const id = await register(card)

    clearReadings()
    await onBridge(card)
    weigh(20_000)
    await managerService.cctvOverride(manager, id, 'reject')

    expect((await laneRepository.lane(LANE))?.phase).toBe('RELEASED')
    expect(lastScreenOf(LANE)?.message).toContain('Ditolak manajer.')
  })

  it('a manager reject on a manned weighbridge without camera sessions opens behind the truck', async () => {
    const id = await register('7800000045')

    clearReadings()

    const holders = vi.spyOn(gateRepository, 'findTrucksOnWeighbridges').mockResolvedValue([
      {
        registrationId: id,
        usage: 'WB5',
        tapId: 'lanetest-tap',
        stageCode: 'wb_in',
      },
    ] as never)

    const rejected = await managerService.cctvOverride(manager, id, 'reject')

    holders.mockRestore()

    // No controller is connected here, so the manager hears that the barrier is still closed.
    expect(rejected.message).toContain('The barrier did not open')
  })

  it('a CCTV approval cannot skip a weight that was never saved', async () => {
    const id = await register('7800000046')

    await prisma.registration.update({
      where: { id },
      data: { cctvValidation: false },
    })

    await expect(managerService.cctvOverride(manager, id, 'approve')).rejects.toMatchObject({
      statusCode: 409,
    })

    const weighed = await agent.post(`/api/weighbridge/${id}/first`).set('Origin', ORIGIN).send({
      weightKg: '20000',
      manualReason: 'Kiosk gagal',
    })

    // The truck is weighed again, then goes on.
    expect(weighed.status).toBe(200)

    await prisma.registration.update({
      where: { id },
      data: {
        stageCode: 'wb_out',
        cctvValidationOut: false,
      },
    })

    await expect(managerService.cctvOverride(manager, id, 'approve')).rejects.toMatchObject({
      statusCode: 409,
    })
  })

  it('a long admin or security name does not stop a cancel or a card', async () => {
    await createOperator('lanetest_admin13', { role: 'ADMIN' })

    await prisma.user.update({
      where: { username: 'lanetest_admin13' },
      data: {
        name: 'A'.repeat(150),
      },
    })

    const admin = await signIn('lanetest_admin13')
    const card = '7800000047'
    const id = await register(card)

    const operator = await prisma.user.findFirstOrThrow({
      where: { username: 'lanetest_operator' },
    })

    const { flowCode, stageCode } = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    const holdAt = async () => {
      const check = await prisma.managerCheck.create({
        data: {
          registrationId: id,
          flowCode,
          stageCode,
        },
      })

      return prisma.weighingHold.create({
        data: {
          registrationId: id,
          step: 'FIRST',
          reason: 'OVER_TARE',
          weighbridge: LANE,
          kioskLane: LANE,
          weightKg: 9_800,
          checkedKg: 9_800,
          message: 'Over tare',
          header: '{}',
          operatorId: operator.id,
          capturedAt: new Date(),
          managerCheckId: check.id,
        },
      })
    }

    await prisma.rfidCard.create({
      data: {
        cardNumber: SECURITY_CARD,
        isSecurityCard: true,
        holderName: 'S'.repeat(100),
      },
    })

    try {
      await prisma.wbLane.deleteMany({})
      clearReadings()
      await onBridge(card)
      await holdAt()

      await prisma.wbLane.update({
        where: { lane: LANE },
        data: { phase: 'LIMIT_HOLD' },
      })

      expect((await dataTap(SECURITY_CARD)).body.data.lane_phase).toBe('RELEASED')
    } finally {
      await prisma.rfidCard.deleteMany({
        where: { cardNumber: SECURITY_CARD },
      })
    }

    await holdAt()

    const cancelled = await admin
      .post(`/api/weighbridge/${id}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reason: 'SALAH TRUK' })

    expect(cancelled.status).toBe(200)
  })

  it('the kiosk gets the percentage deductions of the DOs', async () => {
    await prisma.wbLane.deleteMany({})

    const card = '7800000048'
    const id = await register(card)

    await prisma.registrationDo.updateMany({
      where: { registrationId: id },
      data: {
        deductionKg: null,
        deductionPercent: 2,
      },
    })

    clearReadings()
    await onBridge(card)

    expect(lastScreenOf(LANE)?.truck).toMatchObject({
      deductionKg: '0',
      deductionPercents: ['2'],
    })
  })

  it('a check left on an ended trip cannot bring it back', async () => {
    const id = await register('7800000042')

    const registration = await prisma.registration.update({
      where: { id },
      data: { status: 'CANCELLED' },
    })

    const check = await prisma.managerCheck.create({
      data: {
        registrationId: id,
        flowCode: registration.flowCode,
        stageCode: registration.stageCode,
      },
    })

    await expect(
      managerService.decideManagerCheck(manager, check.id, 'approve'),
    ).rejects.toMatchObject({ statusCode: 422 })

    expect(
      await prisma.registration.findUniqueOrThrow({
        where: { id },
      }),
    ).toMatchObject({ status: 'CANCELLED' })
  })

  it('a call for help ends once the bridge reads empty for a while', () => {
    const now = Date.now()

    const help = (at: number) =>
      publishScreen({
        laneId: LANE,
        phase: 'FAULT',
        needsHelp: true,
        message: 'Palang belum terbuka.',
        at: new Date(at).toISOString(),
      })

    clearReadings()
    help(now)
    weigh(0)
    expect(lastScreenOf(LANE)?.needsHelp).toBe(true)

    help(now - 60_000)
    weigh(20_000)
    expect(lastScreenOf(LANE)?.needsHelp).toBe(true)

    clearReadings()
    weigh(0)
    expect(lastScreenOf(LANE)?.phase).toBe('IDLE')
  })

  it('a reloaded kiosk gets the truck and its reader again', async () => {
    await prisma.wbLane.deleteMany({})

    const card = '7800000025'
    const id = await register(card)

    clearReadings()
    await onBridge(card)

    // Only the first clock reading, the age of the last screen, is 30 s later.
    const reload = () => {
      const clock = vi.spyOn(Date, 'now').mockReturnValueOnce(Date.now() + 30_000)
      const screen = laneService.screenOf(LANE)

      clock.mockRestore()

      return screen
    }

    const screen = await reload()

    expect(screen).toMatchObject({
      phase: 'TAP1_VERIFIED',
      journeyId: id,
      message: 'Tap kartu sekali lagi untuk menimbang.',
      sameReader: false,
      truck: { plateNumber: 'B 9005 SDC' },
    })

    // A screen sent while the saved one is read wins over it.
    const reloading = reload()

    publishScreen({
      laneId: LANE,
      phase: 'FAULT',
      message: 'Dibatalkan',
      at: new Date().toISOString(),
    })

    expect(await reloading).toMatchObject({
      phase: 'FAULT',
      message: 'Dibatalkan',
    })
  })

  it('the truck on an unmanned weighbridge comes from its lane, not from the tap lock', async () => {
    await prisma.wbLane.deleteMany({})

    const truckP = await register(CARD_P)

    expect((await entryTap(CARD_P)).status).toBe(200)

    expect((await trucksOnWeighbridges()).filter((truck) => truck.usage === LANE)).toEqual([
      expect.objectContaining({
        registrationId: truckP,
        tapId: null,
        lanePhase: 'ENTRY_ALLOWED',
      }),
    ])

    // A timed-out session no longer holds the weighbridge, even though its tap-in is not released.
    await prisma.wbLane.update({
      where: { lane: LANE },
      data: {
        expiresAt: new Date(Date.now() - 1_000),
      },
    })

    expect((await trucksOnWeighbridges()).filter((truck) => truck.usage === LANE)).toEqual([])
  })
})
