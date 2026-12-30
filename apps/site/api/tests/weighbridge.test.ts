import request from 'supertest'
import type { RegistrationCreateInput } from '@awb/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import app from '../src/app'
import { env } from '../src/config/env'
import { prisma } from '../src/config/prisma'
import { clearReadings, noteFrame } from '../src/devices'
import holdRepository from '../src/modules/weighbridge/hold.repository'
import { reportDayOf } from '../src/lib/plant-time'
import {
  createOperator,
  DRIVER_PHOTO,
  ORIGIN,
  PASSWORD,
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

    expect(queue.body.data.items).toEqual([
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
      hasDriverPhoto: true,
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
      'Net 289900 kg is more than the 230100.5 kg allowed on DO SK01II02-00139; the truck unloads the extra and weighs out again',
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
    expect(text).toContain('PO         : 1001020083')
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

    // The whole trip is on the journey log, oldest first, with who did it and the stage it left.
    const journey = (await agent.get(`/api/journeys/${id}`).set('Origin', ORIGIN)).body.data

    expect(
      journey.events.map((event: { event: string; fromStageCode: string | null }) => [
        event.event,
        event.fromStageCode,
      ]),
    ).toEqual([
      ['REGISTERED', null],
      ['CCTV_CHECKED', null],
      ['WEIGHED_IN', 'wb_in'],
      ['CCTV_CHECKED', null],
      ['WEIGHED_OUT', 'wb_out'],
      ['TICKET_PRINTED', null],
      ['TICKET_PRINTED', null],
      ['CHECKED_OUT', null],
    ])

    expect(journey).toMatchObject({
      registrationNumber: number,
      plateNumber: 'B 9005 SDC',
    })

    expect(journey.events[4]).toMatchObject({
      source: 'CONSOLE',
      actor: 'wbtest_operator',
      weightKg: '5000',
      stageCode: 'regist_out',
      detail: {
        netKg: '19900',
        doNets: [
          {
            doNumber: 'SK01II02-00139',
            netKg: '19900',
          },
        ],
      },
    })

    expect(journey.events[6]).toMatchObject({
      message: 'PRINTER ERROR/KERTAS RUSAK',
      detail: { copyNumber: 2 },
    })
  })

  it('lets only an admin cancel a truck, before or between its two weights, and frees its card', async () => {
    await createOperator('wbtest_canceller', { role: 'ADMIN' })
    const admin = await signIn('wbtest_canceller')
    const card = `WB-CARD-${++cards}`
    const { id, number } = await register({ cardNumber: card })

    const cancel = (body: object, as = admin) =>
      as.post(`/api/weighbridge/${id}/cancel`).set('Origin', ORIGIN).send(body)

    expect((await cancel({ reason: 'CARGO HABIS' }, agent)).status).toBe(403)

    const early = await register({ cardNumber: `WB-CARD-${++cards}` })

    const before = await admin
      .post(`/api/weighbridge/${early.id}/cancel`)
      .set('Origin', ORIGIN)
      .send({ reason: 'SALAH REGISTRASI' })

    expect(before.status).toBe(200)

    expect(before.body.data).toEqual({
      registrationId: early.id,
      registrationNumber: early.number,
      weighingNumber: null,
      needsLaneCheck: false,
    })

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
      needsLaneCheck: false,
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

    expect(queue.body.data.items).toEqual([])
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

    const cancel = await (
      await signIn('wbtest_canceller')
    )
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

  /** A completed trip of the plate whose second weight is its tare. */
  async function tripWithTare(plateNumber: string, tareKg: string, firstKg = '20000') {
    const { id } = await register({ plateNumber })

    expect(
      (
        await post(id, 'first', {
          ...header,
          weightKg: firstKg,
        })
      ).status,
    ).toBe(200)

    await toWeighOut(id)

    expect(
      (
        await post(id, 'second', {
          ...header,
          weightKg: tareKg,
        })
      ).status,
    ).toBe(200)

    return id
  }

  /** Loading notes come from SAP at registration, so the test turns a registered truck into a sale. */
  async function julTruck(plateNumber: string) {
    const truck = await register({ plateNumber })

    await prisma.registrationDo.updateMany({
      where: { registrationId: truck.id },
      data: { transactionCode: 'JUL' },
    })

    return truck
  }

  async function managerToken() {
    const manager = await createOperator('wbtest_manager')

    const role = await prisma.role.upsert({
      where: { code: 'manager' },
      create: {
        code: 'manager',
        label: 'Manager',
      },
      update: {},
    })

    await prisma.userRole.create({
      data: {
        userId: manager.id,
        roleId: role.id,
      },
    })

    const res = await request(app).post('/api/mobile/login').send({
      username: 'wbtest_manager',
      password: PASSWORD,
    })

    expect(res.status).toBe(200)

    return res.body.data.token as string
  }

  it('keeps the lowest and highest of the last 5 tares, saves them at the first weight and filters the queue', async () => {
    const plateNumber = 'DA 5555 ZZ'

    // The oldest trip is the 6th from now, so its tare is left out.
    const oldest = await tripWithTare(plateNumber, '20000', '30000')

    for (let i = 0; i < 5; i++) await tripWithTare(plateNumber, i % 2 ? '9200' : '9000', '10000')

    const firstTrip = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: oldest },
    })

    expect(firstTrip.referenceTareMinKg).toBeNull()
    expect(firstTrip.referenceTareCount).toBe(0)

    const { id, number } = await register({ plateNumber })
    const form = await agent.get(`/api/weighbridge/${id}`)

    expect(form.body.data.tareHistory).toMatchObject({
      range: {
        minKg: '9000',
        maxKg: '9200',
      },
      marginKg: '0',
      // A purchase weighs in full: its tare comes at weigh out and is not checked.
      isChecked: false,
    })

    expect(form.body.data.tareHistory.records).toHaveLength(5)
    expect(form.body.data.tareHistory.records[0]).toMatchObject({ tareKg: '9000' })
    expect(form.body.data.hold).toBeNull()

    expect(form.body.data.reportDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    const day = (offset: number) => {
      const date = new Date()

      date.setDate(date.getDate() + offset)

      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    }

    const queue = (query: string) => agent.get(`/api/weighbridge/queue?search=${number}&${query}`)

    expect((await queue(`from=${day(0)}&to=${day(0)}`)).body.data.items).toHaveLength(1)
    expect((await queue(`from=${day(1)}`)).body.data.items).toHaveLength(0)
    expect((await queue(`to=${day(-1)}`)).body.data.items).toHaveLength(0)
    expect((await queue(`from=${day(1)}&to=${day(0)}`)).status).toBe(422)

    await post(id, 'first', {
      ...header,
      weightKg: '30000',
    })

    const started = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: id },
    })

    expect(started.referenceTareMinKg?.toString()).toBe('9000')
    expect(started.referenceTareMaxKg?.toString()).toBe('9200')
    expect(started.referenceTareCount).toBe(5)
    expect(started.firstWeighbridge).toBe('WB1')
  }, 30_000)

  it('holds a JUL weigh-in outside its last 5 tares until a manager decides in the app', async () => {
    const plateNumber = 'KB 1234 XY'
    const fewer = await julTruck(plateNumber)

    // Fewer than 5 earlier tares: nothing to check against yet.
    expect((await agent.get(`/api/weighbridge/${fewer.id}`)).body.data.tareHistory).toMatchObject({
      range: null,
      isChecked: false,
    })

    expect(
      (
        await post(fewer.id, 'first', {
          ...header,
          weightKg: '15000',
        })
      ).status,
    ).toBe(200)

    await prisma.registration.update({
      where: { id: fewer.id },
      data: { status: 'CANCELLED' },
    })

    for (const tareKg of ['9000', '9100', '9200', '9300', '9400'])
      await tripWithTare(plateNumber, tareKg)

    const token = await managerToken()

    const decide = (checkId: string, decision: string) =>
      request(app)
        .post(`/api/manager/checks/${checkId}/decision`)
        .set('Authorization', `Bearer ${token}`)
        .send({ decision })

    /** A JUL truck weighing in at `kg`: held when outside 9,000–9,400 kg. */
    async function weighIn(kg: string) {
      const truck = await julTruck(plateNumber)
      const form = await agent.get(`/api/weighbridge/${truck.id}`)

      expect(form.body.data.tareHistory).toMatchObject({
        range: {
          minKg: '9000',
          maxKg: '9400',
        },
        isChecked: true,
      })

      const res = await post(truck.id, 'first', {
        ...header,
        weightKg: kg,
      })

      const hold = await prisma.weighingHold.findFirst({
        where: { registrationId: truck.id },
      })

      return {
        ...truck,
        res,
        hold,
      }
    }

    const inside = await weighIn('9400')

    expect(inside.res.status).toBe(200)
    expect(inside.hold).toBeNull()

    // Over tare: nothing is saved, the console shows the hold and refuses another weight.
    const approved = await weighIn('9500')

    expect(approved.res.status).toBe(409)
    expect(approved.res.body.error).toContain('Tara di luar batas')

    expect(approved.hold).toMatchObject({
      reason: 'OVER_TARE',
      status: 'PENDING',
      weighbridge: 'WB1',
      kioskLane: null,
    })

    expect(
      await prisma.weighing.count({
        where: { registrationId: approved.id },
      }),
    ).toBe(0)

    const heldForm = await agent.get(`/api/weighbridge/${approved.id}`)

    expect(heldForm.body.data.hold).toMatchObject({
      reason: 'OVER_TARE',
      weightKg: '9500',
      limitMinKg: '9000',
      limitMaxKg: '9400',
      atKiosk: false,
    })

    const again = await post(approved.id, 'first', {
      ...header,
      weightKg: '9300',
    })

    expect(again.status).toBe(409)
    expect(again.body.error).toContain('is held')

    const check = await prisma.managerCheck.findUniqueOrThrow({
      where: { id: approved.hold!.managerCheckId! },
    })

    expect(check).toMatchObject({
      registrationId: approved.id,
      stageCode: 'wb_in',
      isRandom: false,
      checkStatus: 'PENDING',
    })

    const approve = await decide(check.id, 'approve')

    expect(approve.status).toBe(200)

    const weighing = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: approved.id },
    })

    expect(weighing.firstWeightKg.toString()).toBe('9500')
    expect(weighing.isOverTare).toBe(true)
    expect(weighing.firstWeighedAt).toEqual(approved.hold!.capturedAt)

    expect(
      await prisma.weighingHold.findUniqueOrThrow({
        where: { id: approved.hold!.id },
      }),
    ).toMatchObject({
      status: 'APPROVED',
      decidedVia: 'MANAGER',
      decidedBy: 'wbtest_manager',
      weighingNumber: weighing.number,
    })

    expect((await decide(check.id, 'approve')).status).toBe(422)

    // The journey shows the held weight and the manager's decision once, as a hold decision.
    const held = await prisma.journeyEvent.findMany({
      where: {
        registrationId: approved.id,
        event: {
          in: ['WEIGHING_HELD', 'HOLD_DECIDED', 'MANAGER_DECIDED', 'WEIGHED_IN'],
        },
      },
      orderBy: { occurredAt: 'asc' },
    })

    expect(held.map((event) => [event.event, event.source, event.actor])).toEqual([
      ['WEIGHING_HELD', 'CONSOLE', 'wbtest_operator'],
      ['WEIGHED_IN', 'CONSOLE', 'wbtest_operator'],
      ['HOLD_DECIDED', 'MOBILE', 'wbtest_manager'],
    ])

    // Sent back: the truck weighs again, and a tare inside the range is saved as usual.
    const sentBack = await weighIn('8800')

    expect(sentBack.res.status).toBe(409)
    expect((await decide(sentBack.hold!.managerCheckId!, 'send_back')).status).toBe(200)

    const retry = await post(sentBack.id, 'first', {
      ...header,
      weightKg: '9100',
    })

    expect(retry.status).toBe(200)
    expect(retry.body.data.isOverTare).toBe(false)

    // Rejected: the trip ends at the weighbridge with no weight and the card is free.
    const rejected = await weighIn('12000')

    expect((await decide(rejected.hold!.managerCheckId!, 'reject')).status).toBe(200)

    expect(
      await prisma.registration.findUniqueOrThrow({
        where: { id: rejected.id },
      }),
    ).toMatchObject({
      status: 'REJECTED',
      stageCode: 'wb_in',
    })

    expect(
      await prisma.weighingHold.findMany({
        where: {
          registrationId: {
            in: [sentBack.id, rejected.id],
          },
        },
        orderBy: { createdAt: 'asc' },
        select: { status: true },
      }),
    ).toEqual([{ status: 'SENT_BACK' }, { status: 'REJECTED' }])

    // Cancelled while held: the hold and its manager check close, so no decision is left waiting.
    const cancelled = await weighIn('12500')

    await createOperator('wbtest_hold_canceller', { role: 'ADMIN' })
    const admin = await signIn('wbtest_hold_canceller')

    expect(
      (
        await admin
          .post(`/api/weighbridge/${cancelled.id}/cancel`)
          .set('Origin', ORIGIN)
          .send({ reason: 'SALAH TRUK' })
      ).status,
    ).toBe(200)

    expect(
      await prisma.weighingHold.findUniqueOrThrow({
        where: { id: cancelled.hold!.id },
      }),
    ).toMatchObject({
      status: 'CANCELLED',
      decidedVia: 'CONSOLE',
      notes: 'SALAH TRUK',
    })

    expect(
      await prisma.managerCheck.findUniqueOrThrow({
        where: { id: cancelled.hold!.managerCheckId! },
      }),
    ).toMatchObject({ checkStatus: 'REJECT' })

    expect((await decide(cancelled.hold!.managerCheckId!, 'approve')).status).toBe(422)

    // An approval that was still saving when the truck was cancelled does not wait again.
    await holdRepository.reopen(cancelled.hold!.id, cancelled.id)

    expect(
      await prisma.weighingHold.findUniqueOrThrow({
        where: { id: cancelled.hold!.id },
      }),
    ).toMatchObject({ status: 'CANCELLED' })

    // A purchase is not checked: its tare comes at weigh out, after the load is gone.
    const purchase = await register({ plateNumber })

    expect(
      (
        await post(purchase.id, 'first', {
          ...header,
          weightKg: '30000',
        })
      ).status,
    ).toBe(200)

    await toWeighOut(purchase.id)

    const tooLight = await post(purchase.id, 'second', {
      ...header,
      weightKg: '7000',
    })

    expect(tooLight.status).toBe(200)
    expect(tooLight.body.data.isOverTare).toBe(false)
  }, 30_000)

  it('never gives a security or bypass card to a truck', async () => {
    await prisma.rfidCard.createMany({
      data: [
        {
          cardNumber: 'SEC-WB-1',
          isSecurityCard: true,
          holderName: 'Budi',
        },
        {
          cardNumber: 'BYPASS-WB-1',
          isBypassCard: true,
        },
      ],
    })

    try {
      for (const [cardNumber, kind] of [
        ['SEC-WB-1', 'security'],
        ['BYPASS-WB-1', 'bypass'],
      ]) {
        const res = await agent
          .post('/api/registrations')
          .set('Origin', ORIGIN)
          .send(registration({ cardNumber }))

        expect(res.status).toBe(422)

        expect(res.body.details.cardNumber).toEqual([
          `Card ${cardNumber} is a ${kind} card; give the truck another card`,
        ])
      }
    } finally {
      await prisma.rfidCard.deleteMany({
        where: {
          cardNumber: {
            in: ['SEC-WB-1', 'BYPASS-WB-1'],
          },
        },
      })
    }
  })

  it('pages the queue, counts both steps with the same search and finds a truck by its DO', async () => {
    const ticket = (n: number) => `QUE-${n}`

    for (const n of [1, 2, 3]) {
      const { id } = await register({
        queueTicketNumber: ticket(n),
      })

      if (n === 3) await toWeighOut(id)
    }

    const queue = (query: string) => agent.get(`/api/weighbridge/queue?search=QUE-&${query}`)

    const tickets = async (query: string) =>
      (await queue(query)).body.data.items.map(
        (row: { queueTicketNumber: string }) => row.queueTicketNumber,
      )

    const page = (await queue('step=FIRST&limit=1')).body.data

    expect(page).toMatchObject({
      total: 2,
      counts: {
        FIRST: 2,
        SECOND: 1,
      },
      pcIp: '127.0.0.1',
    })

    expect(page.items).toEqual([
      expect.objectContaining({
        queueTicketNumber: ticket(1),
        dos: [expect.objectContaining({ relationName: 'PT. SAWIT MAKMUR SEJAHTERA' })],
      }),
    ])

    expect(await tickets('step=FIRST&limit=1&page=2')).toEqual([ticket(2)])
    expect(await tickets('step=FIRST&sortDirection=desc')).toEqual([ticket(2), ticket(1)])
    expect(await tickets('step=SECOND')).toEqual([ticket(3)])
    expect((await agent.get('/api/weighbridge/queue?sortBy=status')).status).toBe(422)

    const byDo = await agent.get('/api/weighbridge/queue?search=SK01II02-00139&step=SECOND')

    expect(
      byDo.body.data.items.map((row: { queueTicketNumber: string }) => row.queueTicketNumber),
    ).toContain(ticket(3))

    const byPo = await agent.get('/api/weighbridge/queue?search=1001020083&step=SECOND')

    expect(
      byPo.body.data.items.map((row: { queueTicketNumber: string }) => row.queueTicketNumber),
    ).toContain(ticket(3))
  })

  it('reads the settled indicator weight of this PC, and refuses anything else', async () => {
    const previous = env.SITE_WEIGHBRIDGES
    const read = () => agent.get('/api/weighbridge/indicator')

    const show = (kg: number, flag: 'stable' | 'unstable' = 'stable') => {
      clearReadings()

      for (const ago of [2_500, 0])
        noteFrame(
          'WB1',
          {
            kg,
            flag,
          },
          Date.now() - ago,
        )
    }

    try {
      env.SITE_WEIGHBRIDGES = 'WB1'
      expect((await request(app).get('/api/weighbridge/indicator')).status).toBe(401)

      show(12_340)
      const ok = await read()

      expect(ok.status).toBe(200)

      expect(ok.body.data).toMatchObject({
        weighbridge: 'WB1',
        weightKg: '12340',
      })

      const refused = async (message: string) => {
        const res = await read()

        expect(res.status).toBe(409)
        expect(res.body.error).toContain(message)
      }

      show(12_340, 'unstable')
      await refused('still moving')
      show(0)
      await refused('no truck on the scale')
      show(env.WB_MAX_CAPTURE_KG + 10)
      await refused('more than the scale can weigh')
      clearReadings()
      await refused('not answering')

      // Two weighbridges and no pc_ip: the API must not guess whose weight this is.
      env.SITE_WEIGHBRIDGES = 'WB1,WB2'
      show(12_340)
      expect((await read()).status).toBe(422)
    } finally {
      env.SITE_WEIGHBRIDGES = previous
      clearReadings()
    }
  })

  it('takes the weighbridge from the PC by pc_ip and the report date from the time', async () => {
    const { id } = await register()
    const previous = env.SITE_WEIGHBRIDGES

    const formWeighbridge = async () =>
      (await agent.get(`/api/weighbridge/${id}`)).body.data.weighbridge

    const queueWeighbridge = async () =>
      (await agent.get('/api/weighbridge/queue?limit=1')).body.data.weighbridge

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
      expect(await queueWeighbridge()).toBeNull()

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
      expect(await queueWeighbridge()).toBe('WB2')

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

  it('fills a multi-DO truck DO by DO up to each loading note plan, then the tolerances, and refuses more', async () => {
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
          weightKg: '10000',
        })
      ).status,
    ).toBe(200)

    // A sale with two loading notes: 10,000 kg + 5% and 2,000 kg + 0%, as SAP gave them at registration.
    for (const [lineNumber, plannedKg, percent] of [
      [1, '10000', '5'],
      [2, '2000', '0'],
    ] as const) {
      await prisma.registrationDo.updateMany({
        where: {
          registrationId: id,
          lineNumber,
        },
        data: {
          transactionCode: 'JUL',
          loadingNoteNumber: `LN-${lineNumber}`,
          loadingNotePlannedKg: plannedKg,
          overDeliveryPercent: percent,
        },
      })
    }

    await toWeighOut(id)

    const form = await agent.get(`/api/weighbridge/${id}`).set('Origin', ORIGIN)

    expect(
      form.body.data.dos.map((line: { limitKg: string; loadingNotePlannedKg: string }) => [
        line.loadingNotePlannedKg,
        line.limitKg,
      ]),
    ).toEqual([
      ['10000', '10500'],
      ['2000', '2000'],
    ])

    const over = await post(id, 'second', {
      ...header,
      weightKg: '22600',
    })

    expect(over.status).toBe(422)

    expect(over.body.details.weightKg).toEqual([
      'Net 12600 kg is more than the 12500 kg allowed on DOs SK01II02-00139, DO-4; the truck unloads the extra and weighs out again',
    ])

    const saved = await post(id, 'second', {
      ...header,
      weightKg: '22400',
    })

    expect(saved.status).toBe(200)
    expect(saved.body.data.netKg).toBe('12400')

    const shares = await prisma.registrationDo.findMany({
      where: { registrationId: id },
      orderBy: { lineNumber: 'asc' },
    })

    // The first DO takes its plan and the 400 kg over both plans; the second takes its plan.
    expect(shares.map((line) => line.netKg?.toString())).toEqual(['10400', '2000'])

    const next = await register()
    const nextForm = await agent.get(`/api/weighbridge/${next.id}`).set('Origin', ORIGIN)
    const before = Number(form.body.data.dos[0].outstandingKg)

    // A later truck sees only the first DO's share taken from that DO.
    expect(Number(nextForm.body.data.dos[0].outstandingKg)).toBe(before - 10400)
  })

  it('splits gross less tare over the DOs in order, then takes each DO deduction from its own share', async () => {
    /** Two sale DOs with loading notes of 10,000 and 5,000 kg; DO 1 deducts 100 kg, DO 2 deducts 2%. */
    async function truck() {
      const registered = await register({
        dos: [
          {
            transactionCode: 'BEL',
            doNumber: 'SK01II02-00139',
            deductionKg: '100',
          },
          {
            transactionCode: 'BEL',
            doNumber: 'DO-4',
            deductionPercent: '2',
          },
        ],
      })

      expect(
        (
          await post(registered.id, 'first', {
            ...header,
            weightKg: '27100',
          })
        ).status,
      ).toBe(200)

      for (const [lineNumber, plannedKg] of [
        [1, '10000'],
        [2, '5000'],
      ] as const) {
        await prisma.registrationDo.updateMany({
          where: {
            registrationId: registered.id,
            lineNumber,
          },
          data: {
            transactionCode: 'JUL',
            loadingNoteNumber: `LN-${lineNumber}`,
            loadingNotePlannedKg: plannedKg,
            overDeliveryPercent: '0',
          },
        })
      }

      await toWeighOut(registered.id)

      return registered
    }

    const { id } = await truck()

    // 15,100 kg fills both plans with 100 kg left over; only the net the DOs can take is allowed.
    const over = await post(id, 'second', {
      ...header,
      weightKg: '12000',
    })

    expect(over.status).toBe(422)

    expect(over.body.details.weightKg).toEqual([
      'Net 14900 kg is more than the 14800 kg allowed on DOs SK01II02-00139, DO-4; the truck unloads the extra and weighs out again',
    ])

    const saved = await post(id, 'second', {
      ...header,
      weightKg: '12100',
    })

    expect(saved.status).toBe(200)
    expect(saved.body.data.netKg).toBe('14800')

    const shares = await prisma.registrationDo.findMany({
      where: { registrationId: id },
      orderBy: { lineNumber: 'asc' },
    })

    expect(
      shares.map((line) => [
        line.receivedKg?.toString(),
        line.deductedKg?.toString(),
        line.netKg?.toString(),
      ]),
    ).toEqual([
      ['10000', '100', '9900'],
      ['5000', '100', '4900'],
    ])

    expect(
      (
        await prisma.weighing.findUniqueOrThrow({
          where: { registrationId: id },
        })
      ).deductionKg?.toString(),
    ).toBe('200')

    const ticket = (await agent.get(`/api/weighbridge/${id}/ticket`)).body.data
    const text: string = ticket.text

    // Several DOs: each DO number stands under the one before, on the same ticket field.
    expect(text).toContain(['DO No.     : SK01II02-00139', '             DO-4'].join('\n'))
    expect(ticket.awaitingCheckOut).toBe(true)

    expect(ticket.dos.map((line: { doNumber: string }) => line.doNumber)).toEqual([
      'SK01II02-00139',
      'DO-4',
    ])

    expect(ticket.weights).toMatchObject({
      receivedKg: '15000',
      deductionKg: '200',
      netKg: '14800',
    })

    expect(text).toContain(
      [
        'NET PER DO',
        'SK01II02-00139',
        ' RECEIVED  :     10,000 KG.',
        ' DEDUCTION :        100 KG.',
        ' NET       :      9,900 KG.',
        'DO-4',
        ' RECEIVED  :      5,000 KG.',
        ' DEDUCTION :        100 KG.',
        ' NET       :      4,900 KG.',
      ].join('\n'),
    )

    // A truck that only fills the first DO takes no deduction for the second.
    const small = await truck()

    expect(
      (
        await post(small.id, 'second', {
          ...header,
          weightKg: '18100',
        })
      ).body.data.netKg,
    ).toBe('8900')

    const smallShares = await prisma.registrationDo.findMany({
      where: { registrationId: small.id },
      orderBy: { lineNumber: 'asc' },
    })

    expect(smallShares.map((line) => line.deductedKg?.toString())).toEqual(['100', '0'])
  })

  it('takes one truck at a time on a weighbridge, from its tap-in until its weight or a release', async () => {
    await prisma.controller.deleteMany({})

    await prisma.controller.createMany({
      data: ['side_a', 'side_b'].map((wbSide) => ({
        controllerIp: '127.0.0.1',
        usage: 'WB1',
        wbSide,
        isWbController: true,
        pcIp: '127.0.0.1',
      })),
    })

    const tap = async (cardNo: string) =>
      (await request(app).post('/api/gate/tap').send({ card_no: cardNo })).body

    const onScale = async () => (await agent.get('/api/weighbridge/queue')).body.data.onScale

    const release = (registrationId: string) =>
      agent.post('/api/weighbridge/release').set('Origin', ORIGIN).send({
        registrationId,
        reason: 'Turned back before weighing',
      })

    const weighIn = (id: string) =>
      post(id, 'first', {
        ...header,
        weightKg: '30000',
      })

    try {
      const first = await register({ cardNumber: '8800000001' })
      const second = await register({ cardNumber: '8800000002' })

      expect((await tap('8800000001')).outcome).toBe('opened')

      expect(await onScale()).toMatchObject({
        registrationId: first.id,
        registrationNumber: first.number,
        step: 'FIRST',
      })

      expect(await tap('8800000002')).toMatchObject({
        outcome: 'rejected',
        message: expect.stringContaining(`WB1 is taken by B 9005 SDC (${first.number})`),
      })

      expect(
        await prisma.tapRecord.count({
          where: { registrationId: second.id },
        }),
      ).toBe(0)

      expect((await weighIn(second.id)).status).toBe(409)

      expect((await release(second.id)).status).toBe(409)
      expect((await release(first.id)).status).toBe(200)
      expect(await onScale()).toBeNull()

      expect((await tap('8800000002')).outcome).toBe('opened')
      expect((await tap('8800000001')).outcome).toBe('rejected')

      // The saved weight moves the truck on, which frees the weighbridge; a new tap clears the release.
      expect((await weighIn(second.id)).status).toBe(200)
      expect((await tap('8800000001')).outcome).toBe('opened')

      expect(
        await prisma.tapRecord.findFirst({
          where: { registrationId: first.id },
        }),
      ).toMatchObject({
        controllerUsage: 'WB1',
        releasedAt: null,
      })

      expect((await release(first.id)).status).toBe(200)

      await register({ cardNumber: '8800000003' })
      await register({ cardNumber: '8800000004' })

      const both = await Promise.all([tap('8800000003'), tap('8800000004')])

      expect(both.map((result) => result.outcome).sort()).toEqual(['opened', 'rejected'])
    } finally {
      await prisma.controller.deleteMany({})
    }
  })

  it('shows the CCTV of this PC weighbridge, never a camera login', async () => {
    await prisma.controller.deleteMany({})

    const cctvEnabled = env.CCTV_ENABLED

    const camera = (controllerIp: string, wbSide: string, cctvStreamUrl: string) => ({
      controllerIp,
      usage: 'WB1',
      wbSide,
      isWbController: true,
      pcIp: '127.0.0.1',
      cctvStreamUrl,
    })

    await prisma.controller.createMany({
      data: [
        camera('10.97.0.1', 'side_a', '/cctv-stream/9101/stream/side_a.mjpg'),
        camera('10.97.0.2', 'side_b', 'rtsp://admin:secret@10.97.0.9/stream1'),
      ],
    })

    const cameras = async (id: string) =>
      (await agent.get(`/api/weighbridge/${id}`)).body.data.cameras

    const sideB = (cctvStreamUrl: string) =>
      prisma.controller.updateMany({
        where: { wbSide: 'side_b' },
        data: { cctvStreamUrl },
      })

    try {
      const { id } = await register()

      expect(await cameras(id)).toEqual([
        {
          side: 'side_a',
          streamUrl: '/cctv-stream/9101/stream/side_a.mjpg',
        },
        {
          side: 'side_b',
          streamUrl: null,
        },
      ])

      await sideB('http://viewer:secret@10.97.0.9/stream.mjpg')
      expect((await cameras(id))[1].streamUrl).toBeNull()

      await sideB('http://10.97.0.9:8081/stream/side_b.mjpg')
      expect((await cameras(id))[1].streamUrl).toBe('http://10.97.0.9:8081/stream/side_b.mjpg')

      // Without its own URL a side shows the CCTV detector's stream, while CCTV is on.
      await prisma.controller.updateMany({
        where: { wbSide: 'side_b' },
        data: {
          cctvStreamUrl: null,
          cctvStreamPort: 9102,
        },
      })

      expect((await cameras(id))[1].streamUrl).toBeNull()
      env.CCTV_ENABLED = 'true'
      expect((await cameras(id))[1].streamUrl).toBe('/cctv-stream/9102/stream/side_b.mjpg')
    } finally {
      env.CCTV_ENABLED = cctvEnabled
      await prisma.controller.deleteMany({})
    }
  })
})
