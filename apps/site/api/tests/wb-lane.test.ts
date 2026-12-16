import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import app from '../src/app'
import { env } from '../src/config/env'
import { barriersOf, bridgeSides, loadControllers } from '../src/config/controllers'
import { prisma } from '../src/config/prisma'
import { clearReadings, currentReading, noteFrame } from '../src/devices'
import { LineReader, parseIndicatorLine } from '../src/devices/indicator/indicator.protocol'
import { serialByKey } from '../src/lib/serial'
import { gateHandlers } from '../src/modules/gate/gate.service'
import holdService from '../src/modules/weighbridge/hold.service'
import laneService from '../src/modules/weighbridge/lane.service'
import { trucksOnWeighbridges } from '../src/modules/weighbridge/weighbridge.service'
import {
  createOperator,
  DRIVER_PHOTO,
  ORIGIN,
  resetOperators,
  seedSapMasters,
  signIn,
} from './helpers'

const LANE = 'WB1'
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
  it('parses continuous-output lines', () => {
    expect(parseIndicatorLine('ST,GS,+0012340kg')).toEqual({
      kg: 12340,
      flag: 'stable',
    })

    expect(parseIndicatorLine('US,GS,-  12.35t')).toEqual({
      kg: -12350,
      flag: 'unstable',
    })

    expect(parseIndicatorLine('  30,120 kg')).toEqual({
      kg: 30120,
      flag: null,
    })

    expect(parseIndicatorLine('ERR')).toBeNull()
  })

  it('skips net frames and takes the number with a unit as the weight', () => {
    expect(parseIndicatorLine('ST,NT,+0002340kg')).toBeNull()

    expect(parseIndicatorLine('01,ST,GS,+0012340kg')).toEqual({
      kg: 12340,
      flag: 'stable',
    })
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
        destinationCode: 'REF',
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

    await register(CARD_E)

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
  })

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
