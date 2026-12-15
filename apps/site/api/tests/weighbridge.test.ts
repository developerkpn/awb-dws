import request from 'supertest'
import type { RegistrationCreateInput } from '@awb/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import app from '../src/app'
import { env } from '../src/config/env'
import { prisma } from '../src/config/prisma'
import { reportDayOf } from '../src/lib/plant-time'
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
    destinationCode: 'REF',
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
      weightKg: '-5',
    })

    expect(invalid.status).toBe(422)
  })

  it('checks a weighed-out truck out, frees its card and prints numbered ticket copies', async () => {
    const card = `WB-CARD-${++cards}`

    const { id, number } = await register({
      cardNumber: card,
      containerNumber: 'TEMU1234567',
      containerSealNumber: 'SEAL-9',
    })

    expect((await agent.get(`/api/weighbridge/${id}/ticket`)).status).toBe(409)

    await post(id, 'first', {
      ...header,
      weightKg: '25000',
    })

    await toWeighOut(id)

    const second = await post(id, 'second', {
      ...header,
      weightKg: '5000',
    })

    expect(second.body.data.stageCode).toBe('regist_out')

    const waiting = await agent.get(`/api/registrations?phase=REGIST_OUT&search=${number}`)

    expect(waiting.body.data.items).toEqual([expect.objectContaining({ number })])

    const preview = await agent.get(`/api/weighbridge/${id}/ticket`)

    expect(preview.status).toBe(200)

    expect(preview.body.data).toMatchObject({
      registrationNumber: number,
      copyNumber: 1,
      printed: false,
    })

    const text: string = preview.body.data.text

    expect(text).toContain('WEIGHBRIDGE TICKET')
    expect(text).toContain(`Document   : ${second.body.data.weighingNumber}`)
    expect(text).toContain('GROSS      :     25,000 KG.')
    expect(text).toContain('Container  : TEMU1234567 SEAL-9')

    const weighed = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: id },
    })

    const wib = (value: Date) => {
      const part = (type: string) =>
        new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Jakarta',
          hourCycle: 'h23',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
          .formatToParts(value)
          .find((p) => p.type === type)!.value

      return `${part('hour')}:${part('minute')}:${part('second')} ${part('day')}-${part('month')}-${part('year')}`
    }

    // Plant time (WIB) whatever the server's time zone is.
    expect(text).toContain(wib(weighed.firstWeighedAt))

    const [y, m, d] = weighed.reportDate.toISOString().slice(0, 10).split('-')

    expect(text).toContain(`Date       : ${d}/${m}/${y}`)
    expect(text).toContain('NET        :     19,900 KG.')
    expect(text.split('\n').every((line) => line.length <= 33)).toBe(true)

    const print = (body: object = {}) =>
      agent.post(`/api/weighbridge/${id}/ticket/print`).set('Origin', ORIGIN).send(body)

    const firstCopy = await print()

    expect(firstCopy.body.data).toMatchObject({
      copyNumber: 1,
      printed: true,
    })

    expect(firstCopy.body.data.text).toContain('Copy       : 01')

    const noReason = await print()

    expect(noReason.status).toBe(422)
    expect(noReason.body.details.reason).toEqual(['Pick why the ticket is printed again'])
    expect((await print({ reason: 'PRINTER ERROR/KERTAS RUSAK' })).body.data.copyNumber).toBe(2)

    const copies = await prisma.weighingTicketPrint.findMany({
      where: {
        weighing: { registrationId: id },
      },
      orderBy: { copyNumber: 'asc' },
    })

    expect(copies.map((copy) => [copy.copyNumber, copy.reason])).toEqual([
      [1, null],
      [2, 'PRINTER ERROR/KERTAS RUSAK'],
    ])

    const exit = () => agent.post(`/api/registrations/${id}/exit`).set('Origin', ORIGIN)

    expect((await exit()).status).toBe(200)
    expect((await exit()).status).toBe(409)

    const saved = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    expect(saved.status).toBe('COMPLETED')
    expect(saved.checkedOutAt).not.toBeNull()

    const cardStatus = await agent.get(`/api/registrations/cards/${card}`)

    expect(cardStatus.body.data.heldBy).toBeNull()
    expect((await agent.get(`/api/weighbridge/${id}/ticket`)).status).toBe(200)
  })

  it('cancels a truck between its two weights and frees its card', async () => {
    const card = `WB-CARD-${++cards}`
    const { id, number } = await register({ cardNumber: card })

    const cancel = (body: object) =>
      agent.post(`/api/weighbridge/${id}/cancel`).set('Origin', ORIGIN).send(body)

    expect((await cancel({ reason: 'CARGO HABIS' })).status).toBe(409)

    const first = await post(id, 'first', {
      ...header,
      weightKg: '4200',
    })

    expect((await cancel({ reason: '' })).status).toBe(422)

    const res = await cancel({ reason: 'LANGSIR PK, CARGO HABIS' })

    expect(res.status).toBe(200)

    expect(res.body.data).toEqual({
      registrationId: id,
      registrationNumber: number,
      weighingNumber: first.body.data.weighingNumber,
    })

    expect((await cancel({ reason: 'LANGSIR PK, CARGO HABIS' })).status).toBe(409)

    const saved = await prisma.registration.findUniqueOrThrow({
      where: { id },
      include: { weighing: true },
    })

    expect(saved.status).toBe('CANCELLED')
    expect(saved.cancelReason).toBe('LANGSIR PK, CARGO HABIS')
    expect(saved.weighing?.status).toBe('CANCELLED')
    expect((await agent.get(`/api/registrations/cards/${card}`)).body.data.heldBy).toBeNull()

    const queue = await agent.get(`/api/weighbridge/queue?search=${number}`)

    expect(queue.body.data).toEqual([])
    expect((await agent.get(`/api/weighbridge/${id}/ticket`)).status).toBe(409)
  })

  it('does not cancel a weighed-out truck; its header is corrected with a reason instead', async () => {
    const { id } = await register()

    await post(id, 'first', {
      ...header,
      weightKg: '25000',
    })

    await toWeighOut(id)

    await post(id, 'second', {
      ...header,
      deliveryNote: 'SJ-1',
      weightKg: '5000',
    })

    const cancel = await agent
      .post(`/api/weighbridge/${id}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reason: 'SALAH' })

    expect(cancel.status).toBe(409)

    const correct = (body: object) =>
      agent.put(`/api/weighbridge/${id}/correction`).set('Origin', ORIGIN).send(body)

    const weighed = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: id },
    })

    const details = {
      reportDate: weighed.reportDate.toISOString().slice(0, 10),
      deliveryNote: 'SJ-1',
      ticketRemark: 'CPO MASUK',
      reportRemark: '',
      sealNumber: '',
      additionalInfo: '',
    }

    expect(
      (
        await correct({
          ...details,
          reason: 'UPDATE',
        })
      ).body.error,
    ).toBe('Nothing was changed')

    const res = await correct({
      ...details,
      reportDate: '2026-12-06',
      deliveryNote: 'SJ-2',
      reason: 'REVISI SURAT JALAN',
    })

    expect(res.status).toBe(200)

    expect(res.body.data.details).toMatchObject({
      reportDate: '2026-12-06',
      deliveryNote: 'SJ-2',
    })

    expect(res.body.data.corrections).toEqual([
      expect.objectContaining({
        reason: 'REVISI SURAT JALAN',
        changes: [
          {
            field: 'reportDate',
            before: details.reportDate,
            after: '2026-12-06',
          },
          {
            field: 'deliveryNote',
            before: 'SJ-1',
            after: 'SJ-2',
          },
        ],
      }),
    ])

    expect(res.body.data.text).toContain('SJ-2')

    const weighing = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: id },
    })

    expect(weighing.reportDate.toISOString().slice(0, 10)).toBe('2026-12-06')
    expect(weighing.netKg?.toString()).toBe('19900')
  })

  it('averages the last 10 tares of the plate, saves it at the first weight and filters the queue', async () => {
    const plateNumber = 'DA 5555 ZZ'

    // The oldest trip is the 11th from now, so its tare is left out of the average.
    const trips = [
      ['30000', '20000'],
      ...Array.from({ length: 10 }, (_, i) => ['10000', i % 2 ? '9200' : '9000']),
    ]

    const weighed: string[] = []

    for (const [firstKg, secondKg] of trips) {
      const { id } = await register({ plateNumber })

      await post(id, 'first', {
        ...header,
        weightKg: firstKg,
      })

      await toWeighOut(id)

      expect(
        (
          await post(id, 'second', {
            ...header,
            weightKg: secondKg,
          })
        ).status,
      ).toBe(200)

      weighed.push(id)
    }

    const firstTrip = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: weighed[0] },
    })

    expect(firstTrip.averageTareKg).toBeNull()
    expect(firstTrip.averageTareCount).toBe(0)

    const { id, number } = await register({ plateNumber })
    const form = await agent.get(`/api/weighbridge/${id}`)

    expect(form.body.data.tareHistory.averageKg).toBe('9100')
    expect(form.body.data.tareHistory.records).toHaveLength(10)
    expect(form.body.data.tareHistory.records[0]).toMatchObject({ tareKg: '9200' })

    expect(form.body.data.reportDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    const day = (offset: number) => {
      const date = new Date()

      date.setDate(date.getDate() + offset)

      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    }

    const queue = (query: string) => agent.get(`/api/weighbridge/queue?search=${number}&${query}`)

    expect((await queue(`from=${day(0)}&to=${day(0)}`)).body.data).toHaveLength(1)
    expect((await queue(`from=${day(1)}`)).body.data).toHaveLength(0)
    expect((await queue(`to=${day(-1)}`)).body.data).toHaveLength(0)
    expect((await queue(`from=${day(1)}&to=${day(0)}`)).status).toBe(422)

    await post(id, 'first', {
      ...header,
      weightKg: '30000',
    })

    const started = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: id },
    })

    expect(started.averageTareKg?.toString()).toBe('9100')
    expect(started.averageTareCount).toBe(10)
  })

  it('records the weighbridge and marks a tare outside the truck range as over tare', async () => {
    const plateNumber = 'KB 1234 XY'

    await prisma.commodity.updateMany({
      where: { code: '8010-10.11102' },
      data: { checkTare: true },
    })

    await prisma.vehicle.updateMany({
      where: { plateNumber },
      data: {
        tareMinKg: 4000,
        tareMaxKg: 6000,
      },
    })

    try {
      const weighOut = async (tareKg: string) => {
        const { id } = await register({ plateNumber })

        await post(id, 'first', {
          ...header,
          weightKg: '20000',
        })

        await toWeighOut(id)

        const form = await agent.get(`/api/weighbridge/${id}`)

        expect(form.body.data.weighbridge).toBe('WB1')

        expect(form.body.data.tareHistory.range).toEqual({
          minKg: '4000',
          maxKg: '6000',
        })

        const res = await post(id, 'second', {
          ...header,
          weightKg: tareKg,
        })

        expect(res.status).toBe(200)

        const weighing = await prisma.weighing.findUniqueOrThrow({
          where: { registrationId: id },
        })

        expect(weighing.firstWeighbridge).toBe('WB1')
        expect(weighing.secondWeighbridge).toBe('WB1')
        expect(weighing.isOverTare).toBe(res.body.data.isOverTare)

        return res.body.data.isOverTare as boolean
      }

      expect(await weighOut('5000')).toBe(false)
      expect(await weighOut('7000')).toBe(true)
      expect(await weighOut('3500')).toBe(true)
    } finally {
      await prisma.commodity.updateMany({
        where: { code: '8010-10.11102' },
        data: { checkTare: false },
      })

      await prisma.vehicle.updateMany({
        where: { plateNumber },
        data: {
          tareMinKg: null,
          tareMaxKg: null,
        },
      })
    }
  })

  it('takes the weighbridge from the PC by pc_ip and the report date from the time', async () => {
    const { id } = await register()
    const previous = env.SITE_WEIGHBRIDGES

    const formWeighbridge = async () =>
      (await agent.get(`/api/weighbridge/${id}`)).body.data.weighbridge

    const wbRow = (controllerIp: string, usage: string, pcIp: string) => ({
      controllerIp,
      usage,
      wbSide: 'side_a',
      isWbController: true,
      pcIp,
    })

    env.SITE_WEIGHBRIDGES = 'WB1,WB2'

    try {
      expect(await formWeighbridge()).toBeNull()

      const unmapped = await post(id, 'first', {
        ...header,
        weightKg: '20000',
      })

      expect(unmapped.status).toBe(422)
      expect(unmapped.body.details.weighbridge[0]).toContain('This PC (127.0.0.1) is not set up')

      await prisma.controller.createMany({
        data: [
          wbRow('10.98.0.1', 'WB2', '127.0.0.1'),
          {
            ...wbRow('10.98.0.2', 'WB2', '127.0.0.1'),
            wbSide: 'side_b',
          },
          wbRow('10.98.0.3', 'WB1', '10.98.9.9'),
        ],
      })

      expect(await formWeighbridge()).toBe('WB2')

      // Whatever the body says, the PC's weighbridge and today's report day are saved.
      const saved = await post(id, 'first', {
        ...header,
        reportDate: '2020-01-01',
        weighbridge: 'WB1',
        weightKg: '20000',
      })

      expect(saved.status).toBe(200)

      const weighing = await prisma.weighing.findUniqueOrThrow({
        where: { registrationId: id },
      })

      expect(weighing.firstWeighbridge).toBe('WB2')
      expect(weighing.reportDate.toISOString().slice(0, 10)).toBe(reportDayOf(new Date()))

      // Mapped to two weighbridges: none, unless the plant lists only one of them.
      await prisma.controller.create({
        data: wbRow('10.98.0.4', 'WB1', '127.0.0.1'),
      })

      await toWeighOut(id)

      expect(await formWeighbridge()).toBeNull()

      env.SITE_WEIGHBRIDGES = 'WB1'

      expect(await formWeighbridge()).toBe('WB1')

      await prisma.controller.deleteMany({
        where: {
          controllerIp: { startsWith: '10.98.' },
        },
      })

      expect(await formWeighbridge()).toBe('WB1')
    } finally {
      env.SITE_WEIGHBRIDGES = previous

      await prisma.controller.deleteMany({
        where: {
          controllerIp: { startsWith: '10.98.' },
        },
      })
    }
  })

  it('refuses a multi-DO truck at the first weight, before it can get stuck at WB OUT', async () => {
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

    const res = await post(id, 'first', {
      ...header,
      weightKg: '20000',
    })

    expect(res.status).toBe(422)
    expect(res.body.error).toMatch(/more than one DO/)
  })
})
