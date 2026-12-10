import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import app from '../src/app'
import { prisma } from '../src/config/prisma'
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
    })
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
    const unknown = await tap('7700000002')

    expect(unknown.status).toBe(403)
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
    expect(res.body.message).toContain('not tapped at a weighbridge controller')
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

  it('lets only a signed-in operator open the barrier from the app', async () => {
    const controller = await prisma.controller.findFirstOrThrow()

    const anonymous = await request(app)
      .post(`/api/gate/${controller.id}/open`)
      .set('Origin', ORIGIN)

    expect(anonymous.status).toBe(401)

    const res = await agent.post(`/api/gate/${controller.id}/open`).set('Origin', ORIGIN)

    expect(res.status).toBe(200)
    expect(res.body.data.result).toBe('not_found')
  })
})
