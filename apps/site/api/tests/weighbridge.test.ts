import request from 'supertest'
import type { RegistrationCreateInput } from '@awb/contracts'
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

let cards = 0

function registration(overrides: Partial<RegistrationCreateInput> = {}): RegistrationCreateInput {
  return {
    cardNumber: `WB-CARD-${++cards}`,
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
    ...overrides,
  }
}

const header = {
  reportDate: '2026-12-07',
  ticketRemark: 'CPO MASUK',
}

describe('weighbridge', () => {
  let agent: TestAgent

  async function register(overrides: Partial<RegistrationCreateInput> = {}) {
    const res = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(registration(overrides))

    expect(res.status).toBe(201)

    return res.body.data as { id: string; number: string }
  }

  const post = (id: string, step: 'first' | 'second', body: object) =>
    agent.post(`/api/weighbridge/${id}/${step}`).set('Origin', ORIGIN).send(body)

  /** TCS stages are not in this app yet, so the test moves the truck to wb_out itself. */
  const toWeighOut = (id: string) =>
    prisma.registration.update({
      where: { id },
      data: { stageCode: 'wb_out' },
    })

  beforeAll(async () => {
    await resetOperators('wbtest_')
    await prisma.registration.deleteMany({})
    await seedSapMasters()
    await createOperator('wbtest_operator')
    agent = await signIn('wbtest_operator')
  })

  afterAll(() => resetOperators('wbtest_'))

  it('requires a signed-in operator and the console origin', async () => {
    expect((await request(app).get('/api/weighbridge/queue')).status).toBe(401)

    const res = await agent
      .post('/api/weighbridge/any/first')
      .set('Origin', 'http://evil.example')
      .send({
        ...header,
        weightKg: '1000',
      })

    expect(res.status).toBe(403)
  })

  it('weighs a truck in at wb_in and out at wb_out, and moves it along its flow', async () => {
    const { id, number } = await register()

    const queue = await agent.get('/api/weighbridge/queue?step=FIRST').set('Origin', ORIGIN)

    expect(queue.status).toBe(200)

    expect(queue.body.data).toEqual([
      expect.objectContaining({
        registrationNumber: number,
        step: 'FIRST',
        weighingNumber: null,
      }),
    ])

    const form = await agent.get(`/api/weighbridge/${id}`).set('Origin', ORIGIN)

    expect(form.status).toBe(200)

    expect(form.body.data).toMatchObject({
      step: 'FIRST',
      plateNumber: 'B 9005 SDC',
      weighing: null,
      dos: [
        {
          doNumber: 'SK01II02-00139',
          quantityKg: '250000',
          outstandingKg: '250000',
          deductionKg: '100',
        },
      ],
      qualities: [
        expect.objectContaining({
          code: 'FFA',
          estateValue: '4.25',
        }),
        expect.objectContaining({ code: 'M&I' }),
      ],
    })

    const first = await post(id, 'first', {
      ...header,
      weightKg: '30000',
    })

    expect(first.status).toBe(200)

    expect(first.body.data).toMatchObject({
      step: 'FIRST',
      weighingNumber: expect.stringMatching(/^EUK1\d{6}$/),
      netKg: null,
    })

    expect(first.body.data.stageCode).not.toBe('wb_in')

    const again = await post(id, 'first', {
      ...header,
      weightKg: '30000',
    })

    expect(again.status).toBe(409)

    await toWeighOut(id)

    const second = await post(id, 'second', {
      ...header,
      weightKg: '10000.5',
      qualities: [
        {
          code: 'ffa',
          factoryValue: '4.5',
        },
      ],
    })

    expect(second.status).toBe(200)

    expect(second.body.data).toMatchObject({
      step: 'SECOND',
      netKg: '19899.5',
      stageCode: 'regist_out',
    })

    const weighing = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: id },
    })

    expect(weighing.status).toBe('COMPLETED')

    expect(weighing.grossKg?.toString()).toBe('30000')
    expect(weighing.tareKg?.toString()).toBe('10000.5')
    expect(weighing.deductionKg?.toString()).toBe('100')

    const quality = await prisma.registrationQuality.findFirstOrThrow({
      where: {
        code: 'FFA',
        registrationDo: { registrationId: id },
      },
    })

    expect(quality.factoryValue).toBe('4.5')

    const saved = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    expect(saved.ticketRemark).toBe('CPO MASUK')
  })

  it('refuses a net above what is left on the DO, for every operator', async () => {
    // The first truck took 19,899.5 kg of the 250,000 kg DO.
    const { id } = await register()

    const form = await agent.get(`/api/weighbridge/${id}`).set('Origin', ORIGIN)

    expect(form.body.data.dos[0].outstandingKg).toBe('230100.5')

    expect(
      (
        await post(id, 'first', {
          ...header,
          weightKg: '300000',
        })
      ).status,
    ).toBe(200)

    await toWeighOut(id)

    const over = await post(id, 'second', {
      ...header,
      weightKg: '10000',
    })

    expect(over.status).toBe(422)

    expect(over.body.details.weightKg).toEqual([
      'Net 289900 kg is more than the 230100.5 kg left on DO SK01II02-00139',
    ])

    await createOperator('wbtest_admin', { role: 'ADMIN' })
    const admin = await signIn('wbtest_admin')

    const asAdmin = await admin
      .post(`/api/weighbridge/${id}/second`)
      .set('Origin', ORIGIN)
      .send({
        ...header,
        weightKg: '10000',
      })

    expect(asAdmin.status).toBe(422)
  })

  it('only weighs a truck at its weighbridge stage, with a real net', async () => {
    const { id } = await register()

    const early = await post(id, 'second', {
      ...header,
      weightKg: '10000',
    })

    expect(early.status).toBe(409)

    expect(
      (
        await post(id, 'first', {
          ...header,
          weightKg: '20000',
        })
      ).status,
    ).toBe(200)

    await toWeighOut(id)

    const same = await post(id, 'second', {
      ...header,
      weightKg: '20000',
    })

    expect(same.status).toBe(422)
    expect(same.body.details.weightKg[0]).toMatch(/equals the first/)

    const unknownQc = await post(id, 'second', {
      ...header,
      weightKg: '15000',
      qualities: [
        {
          code: 'XYZ',
          factoryValue: '1',
        },
      ],
    })

    expect(unknownQc.status).toBe(422)

    expect(unknownQc.body.details.qualities).toEqual([
      'QC XYZ is not on the QC list of DO SK01II02-00139',
    ])

    const invalid = await post(id, 'second', {
      reportDate: 'today',
      weightKg: '-5',
    })

    expect(invalid.status).toBe(422)
  })

  it('does not weigh out more than one DO yet', async () => {
    const { id } = await register({
      dos: [
        {
          transactionCode: 'BEL',
          doNumber: 'SK01II02-00139',
        },
        {
          transactionCode: 'BEL',
          doNumber: 'DO-4',
        },
      ],
    })

    expect(
      (
        await post(id, 'first', {
          ...header,
          weightKg: '20000',
        })
      ).status,
    ).toBe(200)

    await toWeighOut(id)

    const res = await post(id, 'second', {
      ...header,
      weightKg: '15000',
    })

    expect(res.status).toBe(422)
    expect(res.body.error).toMatch(/more than one DO/)
  })
})
