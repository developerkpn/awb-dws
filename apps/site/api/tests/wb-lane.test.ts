import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import app from '../src/app'
import { prisma } from '../src/config/prisma'
import { clearReadings, noteFrame } from '../src/devices'
import { LineReader, parseIndicatorLine } from '../src/devices/indicator/indicator.protocol'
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

/** supertest calls from 127.0.0.1; reader 2 of that board is the WB1 kiosk. */
const kioskTap = (cardNo: string) =>
  request(app).post('/api/gate/tap').send({
    card_no: cardNo,
    reader: 2,
  })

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

describe('unmanned weighbridge lane', () => {
  let agent: TestAgent
  let truckA: string
  let truckB: string

  async function register(cardNumber: string) {
    const res = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send({
        cardNumber,
        driverPhoto: DRIVER_PHOTO,
        weighingType: '2X',
        plateNumber: 'B 9005 SDC',
        transporterCode: 'BMS',
        licenseNumber: '000815290110',
        driverName: 'AGIL HASAN',
        destinations: [{ code: 'REF' }],
        hasOtherPartyWeight: false,
        dos: [
          {
            transactionCode: 'BEL',
            doNumber: 'SK01II02-00139',
            deductions: [
              {
                code: 'SMP',
                deductionKg: '100',
              },
            ],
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
        gateConfig: wbSide === 'side_a' ? '{"kiosk_reader":2}' : null,
      })),
    })
  })

  beforeEach(() => clearReadings())

  afterAll(async () => {
    await prisma.controller.deleteMany({})
    await prisma.wbLane.deleteMany({})
    await resetOperators('lanetest_')
  })

  it('tap 1 shows the truck and holds the lane; another card waits', async () => {
    const res = await kioskTap(CARD_A)

    expect(res.status).toBe(200)

    expect(res.body).toMatchObject({
      success: true,
      data: {
        lane_phase: 'TAP1_VERIFIED',
        registration_id: truckA,
        wb_usage: LANE,
      },
    })

    expect(await prisma.weighing.count()).toBe(0)

    const busy = await kioskTap(CARD_B)

    expect(busy.status).toBe(403)
    expect(busy.body.message).toContain('dipakai truk lain')
  })

  it('tap 2 refuses a missing, empty or moving weight and keeps the session', async () => {
    const none = await kioskTap(CARD_A)

    expect(none.status).toBe(403)
    expect(none.body.message).toContain('tidak terbaca')

    weigh(100)
    expect((await kioskTap(CARD_A)).body.message).toContain('belum berada di atas')

    weigh(30_000, false)

    const moving = await kioskTap(CARD_A)

    expect(moving.body).toMatchObject({
      success: false,
      data: { lane_phase: 'TAP1_VERIFIED' },
    })

    expect(await prisma.weighing.count()).toBe(0)
  })

  it('tap 2 saves the stable weight as the first weight, not typed, and releases the lane', async () => {
    weigh(30_000)

    const res = await kioskTap(CARD_A)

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

    const repeat = await kioskTap(CARD_A)

    expect(repeat.body.data.weighing_number).toBe(res.body.data.weighing_number)
    expect(await prisma.weighing.count()).toBe(1)

    expect((await kioskTap(CARD_B)).body.data).toMatchObject({
      lane_phase: 'TAP1_VERIFIED',
      registration_id: truckB,
    })
  })

  it('weighs out at wb_out with the same rules as the console', async () => {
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

    expect((await kioskTap(CARD_A)).body.data.lane_phase).toBe('TAP1_VERIFIED')

    weigh(10_000)

    const res = await kioskTap(CARD_A)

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

  it('a reader that is not the kiosk still goes to the gate', async () => {
    const res = await request(app).post('/api/gate/tap').send({ card_no: CARD_B })

    expect(res.body.data.lane_phase).toBeUndefined()
  })
})
