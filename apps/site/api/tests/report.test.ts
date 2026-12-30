import request from 'supertest'
import type { RegistrationCreateInput } from '@awb/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import app from '../src/app'
import { prisma } from '../src/config/prisma'
import { reportDayOf } from '../src/lib/plant-time'
import masterService from '../src/modules/master/master.service'
import { isQualityOutspec } from '../src/modules/report/report.service'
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
    cardNumber: `RPT-CARD-${++cards}`,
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
    qualities: [],
    ...overrides,
  }
}

const today = reportDayOf(new Date())

/** The API dates a weighing itself, so a test that needs another day moves it afterwards. */
const moveToReportDate = (registrationId: string, day: string) =>
  prisma.weighing.update({
    where: { registrationId },
    data: {
      reportDate: new Date(`${day}T00:00:00.000Z`),
    },
  })

describe('weighing list report', () => {
  let agent: TestAgent

  const report = (query: string) =>
    agent.get(`/api/reports/weighing-list?${query}`).set('Origin', ORIGIN)

  /** Registers a truck and weighs it in and out; TCS is not in this app, so the test moves it itself. */
  async function weighed(overrides: Partial<RegistrationCreateInput>, second?: string) {
    const created = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(registration(overrides))

    expect(created.status, JSON.stringify(created.body)).toBe(201)

    const id = created.body.data.id as string

    const body = {
      reportDate: today,
      weighbridge: 'WB1',
    }

    const first = await agent
      .post(`/api/weighbridge/${id}/first`)
      .set('Origin', ORIGIN)
      .send({
        ...body,
        weightKg: '30000',
      })

    expect(first.status).toBe(200)

    if (!second) return id

    await prisma.registration.update({
      where: { id },
      data: { stageCode: 'wb_out' },
    })

    const done = await agent
      .post(`/api/weighbridge/${id}/second`)
      .set('Origin', ORIGIN)
      .send({
        ...body,
        weightKg: second,
      })

    expect(done.status).toBe(200)

    return id
  }

  beforeAll(async () => {
    await resetOperators('rpttest_')
    await prisma.registration.deleteMany({})
    await seedSapMasters()
    await createOperator('rpttest_operator')
    agent = await signIn('rpttest_operator')
  })

  afterAll(() => resetOperators('rpttest_'))

  it('requires a signed-in operator and the console origin', async () => {
    const anonymous = await request(app).get(`/api/reports/weighing-list?from=${today}&to=${today}`)

    expect(anonymous.status).toBe(401)

    const foreignWrite = await agent
      .post('/api/registrations')
      .set('Origin', 'http://evil.example')
      .send(registration({}))

    expect(foreignWrite.status).toBe(403)
  })

  it('rejects a period of more than one month or an end before the start', async () => {
    expect((await report('from=2026-01-01&to=2026-02-02')).status).toBe(422)
    expect((await report('from=2026-02-10&to=2026-02-01')).status).toBe(422)
    expect((await report('from=2026-01-01&to=2026-02-01')).status).toBe(200)
    expect((await report('from=2026-01-31&to=2026-02-28')).status).toBe(200)
    expect((await report('to=2026-02-01')).status).toBe(422)
  })

  it('lists finished weighings with gross, tare, deduction and net, and the totals', async () => {
    await weighed(
      {
        dos: [
          {
            transactionCode: 'BEL',
            doNumber: 'SK01II02-00139',
            factoryNet: '15000',
            deductionKg: '100',
          },
        ],
      },
      '10000.5',
    )

    const res = await report(`from=${today}&to=${today}`)

    expect(res.status).toBe(200)

    expect(res.body.data.rows).toEqual([
      expect.objectContaining({
        referenceNumber: expect.stringMatching(/^EUK1\d{6}$/),
        status: 'COMPLETED',
        transactionCode: 'BEL',
        direction: 'I',
        doNumber: 'SK01II02-00139',
        firstWeighbridge: 'WB1',
        secondWeighbridge: 'WB1',
        plateNumber: 'B 9005 SDC',
        factoryGrossKg: '30000',
        factoryTareKg: '10000.5',
        factoryReceivedKg: '19999.5',
        factoryDeductionKg: '100',
        factoryNetKg: '19899.5',
        otherPartyNetKg: null,
        diffKg: null,
      }),
    ])

    expect(res.body.data.totals).toMatchObject({
      rowCount: 1,
      factoryNetKg: '19899.5',
    })
  })

  it('leaves out trucks not yet weighed out unless asked to include them', async () => {
    await weighed({ cardNumber: 'RPT-CARD-OPEN' })

    const finished = await report(`from=${today}&to=${today}`)
    const withOpen = await report(`from=${today}&to=${today}&includeOpen=true`)

    expect(finished.body.data.rows).toHaveLength(1)
    expect(withOpen.body.data.rows).toHaveLength(2)

    expect(withOpen.body.data.rows.map((row: { status: string }) => row.status).sort()).toEqual([
      'COMPLETED',
      'OPEN',
    ])
  })

  it('filters by report type, plate region, DO number and search', async () => {
    const base = `from=${today}&to=${today}&includeOpen=true`

    expect((await report(`${base}&direction=INBOUND`)).body.data.rows).toHaveLength(2)
    expect((await report(`${base}&direction=OUTBOUND`)).body.data.rows).toHaveLength(0)
    expect((await report(`${base}&plateRegion=KALBAR`)).body.data.rows).toHaveLength(0)
    expect((await report(`${base}&plateRegion=NON_KALBAR`)).body.data.rows).toHaveLength(2)
    expect((await report(`${base}&doNumber=00139`)).body.data.rows).toHaveLength(2)
    expect((await report(`${base}&doNumber=NOPE`)).body.data.rows).toHaveLength(0)
    expect((await report(`${base}&search=agil`)).body.data.rows).toHaveLength(2)
    expect((await report(`${base}&search=nobody`)).body.data.rows).toHaveLength(0)
    expect((await report(`${base}&plateNumber=9005`)).body.data.rows).toHaveLength(2)
    expect((await report(`${base}&licenseNumber=000815290110`)).body.data.rows).toHaveLength(2)
    expect((await report(`${base}&transporterCode=BMS`)).body.data.rows).toHaveLength(2)
    expect((await report(`${base}&transporterCode=OTHER`)).body.data.rows).toHaveLength(0)
    expect((await report(`${base}&referenceNumber=EUK1`)).body.data.rows).toHaveLength(2)
  })

  it('does not list a cancelled registration', async () => {
    const id = await weighed({ cardNumber: 'RPT-CARD-CANCEL' }, '12000')

    await prisma.registration.update({
      where: { id },
      data: { status: 'CANCELLED' },
    })

    const res = await report(`from=${today}&to=${today}&includeOpen=true`)

    expect(res.body.data.rows).toHaveLength(2)
  })

  it('supports server-side pagination and preserves full totals', async () => {
    const p1 = await report(`from=${today}&to=${today}&includeOpen=true&page=1&pageSize=1`)
    const p2 = await report(`from=${today}&to=${today}&includeOpen=true&page=2&pageSize=1`)

    expect(p1.status).toBe(200)
    expect(p2.status).toBe(200)
    expect(p1.body.data.page).toBe(1)
    expect(p1.body.data.pageSize).toBe(1)
    expect(p1.body.data.rows).toHaveLength(1)
    expect(p2.body.data.rows).toHaveLength(1)
    expect(p1.body.data.totals.rowCount).toBeGreaterThanOrEqual(2)
    expect(p2.body.data.totals.rowCount).toBe(p1.body.data.totals.rowCount)
    expect(p1.body.data.rows[0].referenceNumber).not.toBe(p2.body.data.rows[0].referenceNumber)
  })

  it('returns distinct q-standards for lookup', async () => {
    const created = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(registration({ cardNumber: 'RPT-CARD-QSTD' }))

    expect(created.status).toBe(201)

    await prisma.registrationDo.updateMany({
      where: { registrationId: created.body.data.id as string },
      data: { qStandard: 'ISCC-EU' },
    })

    const res = await agent.get('/api/reports/q-standards?search=ISCC').set('Origin', ORIGIN)

    expect(res.status).toBe(200)
    expect(res.body.data).toContain('ISCC-EU')
  })

  it('filters unweighed registrations by WIB time using registeredAt', async () => {
    const created = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(registration({ cardNumber: 'RPT-CARD-WIB-TIME' }))

    expect(created.status).toBe(201)

    const id = created.body.data.id as string
    const regNumber = created.body.data.number as string

    await prisma.registration.update({
      where: { id },
      data: {
        registeredAt: new Date(`${today}T10:00:00+07:00`),
      },
    })

    const inside = await report(
      `from=${today}&to=${today}&timeFrom=09:00&timeTo=11:00&includeNotWeighed=true&referenceNumber=${regNumber}`,
    )

    const outside = await report(
      `from=${today}&to=${today}&timeFrom=12:00&timeTo=13:00&includeNotWeighed=true&referenceNumber=${regNumber}`,
    )

    expect(inside.status).toBe(200)

    expect(
      inside.body.data.rows.map((r: { referenceNumber: string }) => r.referenceNumber),
    ).toContain(regNumber)

    expect(outside.status).toBe(200)
    expect(outside.body.data.rows).toHaveLength(0)
  })

  it('shows gunnyCount and copraCount only on the first DO of a multi-DO truck', async () => {
    const created = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(
        registration({
          cardNumber: 'RPT-CARD-MULTIDO',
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
        }),
      )

    expect(created.status).toBe(201)

    const id = created.body.data.id as string

    const reg = await prisma.registration.update({
      where: { id },
      data: {
        gunnyCount: '50',
        copraCount: '12',
      },
    })

    const weighing = await prisma.weighing.create({
      data: {
        registrationId: id,
        number: 'EUK1999901',
        reportDate: new Date(`${today}T00:00:00.000Z`),
        status: 'OPEN',
        firstWeightKg: '30000',
        firstWeighedAt: new Date(),
        firstWeighedById: reg.createdById,
        firstWeighbridge: 'WB1',
      },
    })

    const res = await report(
      `from=${today}&to=${today}&includeOpen=true&referenceNumber=${weighing.number}`,
    )

    expect(res.status).toBe(200)
    expect(res.body.data.rows).toHaveLength(2)

    expect(res.body.data.rows[0]).toMatchObject({
      gunnyCount: '50',
      copraCount: '12',
    })

    expect(res.body.data.rows[1]).toMatchObject({
      gunnyCount: null,
      copraCount: null,
    })
  })

  it('computes lossKg as sender net minus mill net only on receipts with an STO number', async () => {
    const withStoId = await weighed(
      {
        cardNumber: 'RPT-CARD-LOSS-STO',
        hasOtherPartyWeight: true,
        otherPartyReference: 'EXT-STO-1',
        otherPartyWeighedAt: `${today}T06:00:00.000Z`,
        otherPartyGross: '30030',
        otherPartyTare: '10100',
      },
      '10000',
    )

    await prisma.registrationDo.updateMany({
      where: { registrationId: withStoId },
      data: { stoNumber: '4500012345' },
    })

    const noStoId = await weighed(
      {
        cardNumber: 'RPT-CARD-LOSS-NOSTO',
        hasOtherPartyWeight: true,
        otherPartyReference: 'EXT-NOSTO-1',
        otherPartyWeighedAt: `${today}T06:00:00.000Z`,
        otherPartyGross: '30030',
        otherPartyTare: '10100',
      },
      '10000',
    )

    await prisma.registrationDo.updateMany({
      where: { registrationId: noStoId },
      data: { stoNumber: null },
    })

    const withStoWb = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: withStoId },
    })

    const noStoWb = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: noStoId },
    })

    const resSto = await report(`from=${today}&to=${today}&referenceNumber=${withStoWb.number}`)
    const resNoSto = await report(`from=${today}&to=${today}&referenceNumber=${noStoWb.number}`)

    // Sender net = 30030 - 10100 = 19930; mill net = 30000 - 10000 - 100 = 19900 -> lossKg = +30
    expect(resSto.body.data.rows[0].lossKg).toBe('30')
    expect(resSto.body.data.totals.lossKg).toBe('30')
    expect(resNoSto.body.data.rows[0].lossKg).toBe('0')
  })
})

describe('outstanding DO report', () => {
  let agent: TestAgent

  const report = (query: string) =>
    agent.get(`/api/reports/outstanding-do?${query}`).set('Origin', ORIGIN)

  beforeAll(async () => {
    await resetOperators('rptos_')
    await seedSapMasters()
    await createOperator('rptos_op')
    agent = await signIn('rptos_op')

    await prisma.contract.upsert({
      where: {
        doNumber_source: {
          doNumber: 'OS-TEST-01',
          source: 'SAP',
        },
      },
      update: {
        isClosed: false,
        quantityKg: '100000',
      },
      create: {
        doNumber: 'OS-TEST-01',
        doDate: new Date('2026-05-26T00:00:00.000Z'),
        contractNumber: 'CTR-OS-01',
        transactionCode: 'JUL',
        commodityCode: '8010-10.11102',
        relationCode: 'AASTAR',
        quantityKg: '100000',
        incoterm: 'FOB',
        soNumber: 'SO-001',
        isClosed: false,
        source: 'SAP',
        isActive: true,
      },
    })

    await prisma.contract.upsert({
      where: {
        doNumber_source: {
          doNumber: 'OS-TEST-02',
          source: 'SAP',
        },
      },
      update: {
        isClosed: true,
        quantityKg: '50000',
      },
      create: {
        doNumber: 'OS-TEST-02',
        doDate: new Date('2026-05-27T00:00:00.000Z'),
        transactionCode: 'JUL',
        commodityCode: '8010-10.11102',
        relationCode: 'AASTAR',
        quantityKg: '50000',
        isClosed: true,
        source: 'SAP',
        isActive: true,
      },
    })
  })

  afterAll(async () => {
    await prisma.contract.deleteMany({
      where: {
        doNumber: {
          in: ['OS-TEST-01', 'OS-TEST-02'],
        },
      },
    })

    await resetOperators('rptos_')
  })

  it('rejects missing DO number range', async () => {
    const missingFrom = await report(
      `reportType=GOOD_ISSUE&doNumberTo=OS-TEST-02&currentDate=${today}`,
    )

    const missingTo = await report(
      `reportType=GOOD_ISSUE&doNumberFrom=OS-TEST-01&currentDate=${today}`,
    )

    expect(missingFrom.status).toBe(422)
    expect(missingTo.status).toBe(422)
  })

  it('returns outstanding DO rows and respects showClosedDo and reportType', async () => {
    const openOnly = await report(
      `reportType=GOOD_ISSUE&doNumberFrom=OS-TEST-01&doNumberTo=OS-TEST-02&currentDate=${today}`,
    )

    expect(openOnly.status).toBe(200)
    expect(openOnly.body.data.rows).toHaveLength(1)

    expect(openOnly.body.data.rows[0]).toMatchObject({
      doNumber: 'OS-TEST-01',
      partyKg: '100000',
      netQtyKg: '0',
      outstandingKg: '100000',
    })

    const withClosed = await report(
      `reportType=GOOD_ISSUE&showClosedDo=true&doNumberFrom=OS-TEST-01&doNumberTo=OS-TEST-02&currentDate=${today}`,
    )

    expect(withClosed.status).toBe(200)
    expect(withClosed.body.data.rows).toHaveLength(2)

    expect(withClosed.body.data.totals).toMatchObject({
      rowCount: 2,
      partyKg: '150000',
      outstandingKg: '150000',
    })

    const goodReceive = await report(
      `reportType=GOOD_RECEIVE&showClosedDo=true&doNumberFrom=OS-TEST-01&doNumberTo=OS-TEST-02&currentDate=${today}`,
    )

    expect(goodReceive.status).toBe(200)
    expect(goodReceive.body.data.rows).toHaveLength(0)
  })
})

describe('qc report', () => {
  let agent: TestAgent
  const createdRegIds: string[] = []

  const report = (query: string) => agent.get(`/api/reports/qc?${query}`).set('Origin', ORIGIN)

  beforeAll(async () => {
    await seedSapMasters()
    await createOperator('rptqc_admin')
    agent = await signIn('rptqc_admin')

    const r1 = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(
        registration({
          plateNumber: 'KB 1234 XY',
          qualities: [
            {
              code: 'FFA',
              estateValue: '4.100',
            },
            {
              code: 'M&I',
              estateValue: '0.300',
            },
          ],
        }),
      )

    expect(r1.status).toBe(201)
    const id1 = r1.body.data.id as string

    createdRegIds.push(id1)

    await agent.post(`/api/weighbridge/${id1}/first`).set('Origin', ORIGIN).send({
      reportDate: today,
      weighbridge: 'WB1',
      weightKg: '30000',
    })

    await prisma.registration.update({
      where: { id: id1 },
      data: { stageCode: 'wb_out' },
    })

    const s1 = await agent
      .post(`/api/weighbridge/${id1}/second`)
      .set('Origin', ORIGIN)
      .send({
        reportDate: today,
        weighbridge: 'WB1',
        weightKg: '10000',
        qualities: [
          {
            code: 'FFA',
            factoryValue: '5.500',
          },
          {
            code: 'M&I',
            factoryValue: '0.250',
          },
        ],
      })

    expect(s1.status).toBe(200)

    const r2 = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(
        registration({
          plateNumber: 'DA 5555 ZZ',
          qualities: [
            {
              code: 'FFA',
              estateValue: '3.500',
            },
            {
              code: 'M&I',
              estateValue: '0.200',
            },
          ],
        }),
      )

    expect(r2.status).toBe(201)
    const id2 = r2.body.data.id as string

    createdRegIds.push(id2)

    await agent.post(`/api/weighbridge/${id2}/first`).set('Origin', ORIGIN).send({
      reportDate: today,
      weighbridge: 'WB1',
      weightKg: '30000',
    })

    await prisma.registration.update({
      where: { id: id2 },
      data: { stageCode: 'wb_out' },
    })

    const s2 = await agent
      .post(`/api/weighbridge/${id2}/second`)
      .set('Origin', ORIGIN)
      .send({
        reportDate: today,
        weighbridge: 'WB1',
        weightKg: '10000',
        qualities: [
          {
            code: 'FFA',
            factoryValue: '4.200',
          },
          {
            code: 'M&I',
            factoryValue: '0.220',
          },
        ],
      })

    expect(s2.status).toBe(200)
  })

  afterAll(async () => {
    if (createdRegIds.length) {
      await prisma.weighing.deleteMany({
        where: {
          registrationId: { in: createdRegIds },
        },
      })

      await prisma.registration.deleteMany({
        where: {
          id: { in: createdRegIds },
        },
      })
    }

    await resetOperators('rptqc_')
  })

  it('rejects date range over one month when useDateFilter is true', async () => {
    const res = await report('direction=INBOUND&useDateFilter=true&from=2026-01-01&to=2026-03-01')

    expect(res.status).toBe(422)
  })

  it('returns grouped QC rows and filters outspecOnly and direction', async () => {
    const all = await report(`direction=INBOUND&useDateFilter=true&from=${today}&to=${today}`)

    expect(all.status).toBe(200)
    expect(all.body.data.rowCount).toBeGreaterThanOrEqual(2)

    const cpoGroup = all.body.data.groups.find(
      (g: { commodityCode: string }) => g.commodityCode === '8010-10.11102',
    )

    expect(cpoGroup).toBeDefined()

    expect(cpoGroup.qualityColumns.map((c: { code: string }) => c.code)).toEqual(
      expect.arrayContaining(['FFA', 'M&I']),
    )

    const outspec = await report(
      `direction=INBOUND&useDateFilter=true&from=${today}&to=${today}&outspecOnly=true`,
    )

    expect(outspec.status).toBe(200)

    const outspecPlates = outspec.body.data.groups.flatMap(
      (g: { rows: Array<{ plateNumber: string }> }) => g.rows.map((r) => r.plateNumber),
    )

    expect(outspecPlates).toContain('KB 1234 XY')
    expect(outspecPlates).not.toContain('DA 5555 ZZ')

    const outbound = await report(`direction=OUTBOUND&useDateFilter=true&from=${today}&to=${today}`)

    expect(outbound.status).toBe(200)
    expect(outbound.body.data.groups).toHaveLength(0)
  })

  it('ignores spec 0 / 0.000 and applies minimum direction for DOBI vs maximum for FFA/M&I/D&S', () => {
    expect(isQualityOutspec('FFA', '0', '4.200', null)).toBe(false)
    expect(isQualityOutspec('M&I', '0.000', '0.350', null)).toBe(false)
    expect(isQualityOutspec('DOBI', '0.000', '2.100', null)).toBe(false)
    expect(isQualityOutspec('DOBI', '2', null, '0.000')).toBe(false)
    expect(isQualityOutspec('DOBI', '2', '0', '0.000')).toBe(false)
    expect(isQualityOutspec('DOBI', '2', '0.000', '2.610')).toBe(false)
    expect(isQualityOutspec('FFA', '5.000', '5.100', null)).toBe(true)
    expect(isQualityOutspec('FFA', '5.000', '5.000', null)).toBe(false)
    expect(isQualityOutspec('D&S', '8.000', '8.200', null)).toBe(true)
    expect(isQualityOutspec('DOBI', '2', '1.85', null)).toBe(true)
    expect(isQualityOutspec('DOBI', '2', '2.30', null)).toBe(false)
  })
})

describe('driver blacklist report', () => {
  let agent: TestAgent
  const createdDriverIds: string[] = []

  const report = (query: string) =>
    agent.get(`/api/reports/driver-blacklist?${query}`).set('Origin', ORIGIN)

  beforeAll(async () => {
    await resetOperators('rptbl_')
    await createOperator('rptbl_op', { role: 'ADMIN' })
    agent = await signIn('rptbl_op')

    const blacklistedAt = new Date('2024-01-15T08:00:00.000Z')

    const drivers = await Promise.all([
      prisma.driver.create({
        data: {
          licenseNumber: 'BL-SIM-K1-01',
          name: 'ALBERTUS REDE',
          address: 'DSN ENTAPAN RT3 KAMPUH BONTI SANGGAU',
          birthPlace: 'NUAGIU, NTT',
          birthDate: new Date('1982-09-29T00:00:00.000Z'),
          truckNumber: 'KB 8701 DJ',
          isBlacklisted: true,
          blacklistReason: 'TERDAPAT PASIR DAN BATU SERTA SEMEN',
          blacklistedAt,
          source: 'SAP',
        },
      }),
      prisma.driver.create({
        data: {
          licenseNumber: 'BL-SIM-K2-01',
          name: 'BUDI SANTOSO',
          address: 'JL MERDEKA NO 10',
          birthPlace: 'PONTIANAK',
          birthDate: new Date('1985-05-12T00:00:00.000Z'),
          truckNumber: 'KB 9999 XX',
          isBlacklisted: true,
          blacklistReason: 'PELANGGARAN TIMBANGAN',
          blacklistedAt,
          source: 'SAP',
        },
      }),
    ])

    createdDriverIds.push(...drivers.map((d) => d.id))
  })

  afterAll(async () => {
    if (createdDriverIds.length) {
      await prisma.driver.deleteMany({
        where: {
          id: { in: createdDriverIds },
        },
      })
    }

    await resetOperators('rptbl_')
  })

  it('populates company/location lookup with this plant and returns one unified plant group', async () => {
    const locations = await agent
      .get('/api/reports/driver-blacklist/locations')
      .set('Origin', ORIGIN)

    expect(locations.status).toBe(200)
    expect(locations.body.data).toHaveLength(1)
    expect(locations.body.data[0].companyCode).toBeTruthy()
    expect(locations.body.data[0].locationCode).toBeTruthy()

    const plantLoc = locations.body.data[0] as { companyCode: string; locationCode: string }

    const res = await report(
      `companyCode=${plantLoc.companyCode}&locationCode=${plantLoc.locationCode}&useDateFilter=true&from=2024-01-01&to=2024-01-31`,
    )

    expect(res.status).toBe(200)
    expect(res.body.data.groups).toHaveLength(1)
    expect(res.body.data.groups[0].locationCode).toBe(plantLoc.locationCode)

    const licenses = res.body.data.groups[0].rows.map(
      (r: { licenseNumber: string }) => r.licenseNumber,
    )

    expect(licenses).toEqual(expect.arrayContaining(['BL-SIM-K1-01', 'BL-SIM-K2-01']))

    const otherPlant = await report(
      'companyCode=ZZ&locationCode=Z9&useDateFilter=true&from=2024-01-01&to=2024-01-31',
    )

    expect(otherPlant.status).toBe(200)
    expect(otherPlant.body.data.rowCount).toBe(0)
  })

  it('filters by blacklist date range', async () => {
    const outside = await report('useDateFilter=true&from=2025-01-01&to=2025-01-31')

    expect(outside.status).toBe(200)

    const licenses = outside.body.data.groups.flatMap(
      (g: { rows: Array<{ licenseNumber: string }> }) => g.rows.map((r) => r.licenseNumber),
    )

    expect(licenses).not.toContain('BL-SIM-K1-01')
    expect(licenses).not.toContain('BL-SIM-K2-01')
  })
})

describe('la1 report', () => {
  let agent: TestAgent

  const la1 = (query: string) => agent.get(`/api/reports/la1?${query}`).set('Origin', ORIGIN)

  async function weighedOn(
    reportDate: string,
    overrides: Partial<RegistrationCreateInput>,
    firstWeight: string,
    secondWeight: string,
  ) {
    const created = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(registration(overrides))

    expect(created.status, JSON.stringify(created.body)).toBe(201)

    const id = created.body.data.id as string

    const first = await agent.post(`/api/weighbridge/${id}/first`).set('Origin', ORIGIN).send({
      reportDate,
      weighbridge: 'WB1',
      weightKg: firstWeight,
    })

    expect(first.status).toBe(200)

    await prisma.registration.update({
      where: { id },
      data: { stageCode: 'wb_out' },
    })

    const done = await agent.post(`/api/weighbridge/${id}/second`).set('Origin', ORIGIN).send({
      reportDate,
      weighbridge: 'WB1',
      weightKg: secondWeight,
    })

    expect(done.status).toBe(200)
    await moveToReportDate(id, reportDate)

    return id
  }

  beforeAll(async () => {
    await resetOperators('rptla1_')
    await prisma.registration.deleteMany({})
    await seedSapMasters()

    await prisma.contract.upsert({
      where: {
        doNumber_source: {
          doNumber: 'DO-LA1-GI',
          source: 'SAP',
        },
      },
      update: {
        transactionCode: 'JUL',
        commodityCode: '8010-10.11102',
        relationCode: 'AT11002698',
        quantityKg: '100000',
        isClosed: false,
        isActive: true,
      },
      create: {
        doNumber: 'DO-LA1-GI',
        transactionCode: 'JUL',
        commodityCode: '8010-10.11102',
        relationCode: 'AT11002698',
        quantityKg: '100000',
        isClosed: false,
        source: 'SAP',
        isActive: true,
      },
    })

    await createOperator('rptla1_operator')
    agent = await signIn('rptla1_operator')
  })

  afterAll(async () => {
    await prisma.contract.deleteMany({
      where: { doNumber: 'DO-LA1-GI' },
    })

    await resetOperators('rptla1_')
  })

  it('requires commodityCode and relationCode', async () => {
    const noCommodity = await la1(`from=${today}&to=${today}&relationCode=AT11002698`)
    const noSupplier = await la1(`from=${today}&to=${today}&commodityCode=8010-10.11102`)

    expect(noCommodity.status).toBe(422)
    expect(noSupplier.status).toBe(422)
  })

  it('filters GR/GI, returns deductionKg, and computes U/ Today as a running total within the period', async () => {
    const prevDate = reportDayOf(new Date(Date.now() - 86_400_000))

    // Prior-day GR (outside selected period): must NOT be added into period U/ Today
    await weighedOn(
      prevDate,
      {
        dos: [
          {
            transactionCode: 'BEL',
            doNumber: 'SK01II02-00139',
            commodityCode: '8010-10.11102',
            commodityName: 'CRUDE PALM OIL FFA 3.5-5',
            relationCode: 'AT11002698',
            relationName: 'PT. SAWIT MAKMUR SEJAHTERA',
            deductionKg: '100',
          },
        ],
      },
      '20000',
      '10000',
    )

    // Today GR: Gross 15000 - Tare 5000 = Received 10000, Deduction 200, Net 9800
    await weighedOn(
      today,
      {
        dos: [
          {
            transactionCode: 'BEL',
            doNumber: 'SK01II02-00139',
            commodityCode: '8010-10.11102',
            commodityName: 'CRUDE PALM OIL FFA 3.5-5',
            relationCode: 'AT11002698',
            relationName: 'PT. SAWIT MAKMUR SEJAHTERA',
            deductionKg: '200',
          },
        ],
      },
      '15000',
      '5000',
    )

    // Today GI: Tare 5000, Gross 12000 -> Received 7000, Deduction 0, Net 7000
    await weighedOn(
      today,
      {
        dos: [
          {
            transactionCode: 'JUL',
            doNumber: 'DO-LA1-GI',
            loadingNoteNumber: 'LN-LA1-GI',
            commodityCode: '8010-10.11102',
            commodityName: 'CRUDE PALM OIL FFA 3.5-5',
            relationCode: 'AT11002698',
            relationName: 'PT. SAWIT MAKMUR SEJAHTERA',
          },
        ],
      },
      '5000',
      '12000',
    )

    const grRes = await la1(
      `from=${today}&to=${today}&direction=INBOUND&commodityCode=8010-10.11102&relationCode=AT11002698`,
    )

    expect(grRes.status).toBe(200)
    expect(grRes.body.data.rows).toHaveLength(1)

    expect(grRes.body.data.rows[0]).toMatchObject({
      doNumber: 'SK01II02-00139',
      grossKg: '15000',
      tareKg: '5000',
      receivedKg: '10000',
      deductionKg: '200',
      netKg: '9800',
      receivedUpToDateKg: '10000',
      netUpToDateKg: '9800',
    })

    expect(grRes.body.data.totals).toMatchObject({
      rowCount: 1,
      receivedKg: '10000',
      deductionKg: '200',
      netKg: '9800',
      receivedUpToDateKg: '10000',
      netUpToDateKg: '9800',
    })

    const giRes = await la1(
      `from=${today}&to=${today}&direction=OUTBOUND&commodityCode=8010-10.11102&relationCode=AT11002698`,
    )

    expect(giRes.status).toBe(200)
    expect(giRes.body.data.rows).toHaveLength(1)

    expect(giRes.body.data.rows[0]).toMatchObject({
      doNumber: 'DO-LA1-GI',
      receivedKg: '7000',
      deductionKg: '0',
      netKg: '7000',
      receivedUpToDateKg: '7000',
      netUpToDateKg: '7000',
    })

    const allRes = await la1(
      `from=${today}&to=${today}&direction=ALL&commodityCode=8010-10.11102&relationCode=AT11002698`,
    )

    expect(allRes.status).toBe(200)
    expect(allRes.body.data.rows).toHaveLength(2)
    expect(allRes.body.data.rows[0].netUpToDateKg).toBe('9800')
    expect(allRes.body.data.rows[1].netUpToDateKg).toBe('16800')

    expect(allRes.body.data.totals).toMatchObject({
      rowCount: 2,
      receivedKg: '17000',
      deductionKg: '200',
      netKg: '16800',
      receivedUpToDateKg: '17000',
      netUpToDateKg: '16800',
    })
  })
})

describe('goods report (GR/GI)', () => {
  let agent: TestAgent

  const goods = (query: string) => agent.get(`/api/reports/goods?${query}`).set('Origin', ORIGIN)

  async function weighedOn(
    reportDate: string,
    doNumber: string,
    firstKg: string,
    secondKg: string | null,
  ) {
    const created = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(
        registration({
          dos: [
            {
              transactionCode: 'BEL',
              doNumber,
              commodityCode: '8010-10.11102',
              commodityName: 'CRUDE PALM OIL FFA 3.5-5',
              relationCode: 'AT11002698',
              relationName: 'PT. SAWIT MAKMUR SEJAHTERA',
            },
          ],
        }),
      )

    expect(created.status, JSON.stringify(created.body)).toBe(201)

    const id = created.body.data.id as string

    const first = await agent.post(`/api/weighbridge/${id}/first`).set('Origin', ORIGIN).send({
      reportDate,
      weighbridge: 'WB1',
      weightKg: firstKg,
    })

    expect(first.status).toBe(200)

    if (secondKg !== null) {
      await prisma.registration.update({
        where: { id },
        data: { stageCode: 'wb_out' },
      })

      const done = await agent.post(`/api/weighbridge/${id}/second`).set('Origin', ORIGIN).send({
        reportDate,
        weighbridge: 'WB1',
        weightKg: secondKg,
      })

      expect(done.status).toBe(200)
    }

    await moveToReportDate(id, reportDate)

    return id
  }

  beforeAll(async () => {
    await resetOperators('rptgoods_')
    await prisma.registration.deleteMany({})
    await seedSapMasters()

    await prisma.contract.upsert({
      where: {
        doNumber_source: {
          doNumber: 'DO-GOODS-01',
          source: 'SAP',
        },
      },
      update: {
        quantityKg: 50_000,
        poNumber: '1001027934',
        poItem: '00010',
        isActive: true,
      },
      create: {
        doNumber: 'DO-GOODS-01',
        transactionCode: 'BEL',
        commodityCode: '8010-10.11102',
        relationCode: 'AT11002698',
        quantityKg: 50_000,
        poNumber: '1001027934',
        poItem: '00010',
        source: 'SAP',
      },
    })

    await prisma.vehicle.updateMany({
      where: {
        plateNumber: 'B 9005 SDC',
        source: 'SAP',
      },
      data: {
        plateType: 'K',
      },
    })

    await createOperator('rptgoods_operator')
    agent = await signIn('rptgoods_operator')
  })

  afterAll(async () => {
    await prisma.vehicle.updateMany({
      where: {
        plateNumber: 'B 9005 SDC',
        source: 'SAP',
      },
      data: {
        plateType: null,
      },
    })

    await prisma.contract.deleteMany({
      where: { doNumber: 'DO-GOODS-01' },
    })

    await resetOperators('rptgoods_')
  })

  it('rejects invalid date range', async () => {
    expect((await goods('from=2026-01-01&to=2026-02-02')).status).toBe(422)
    expect((await goods('from=2026-02-10&to=2026-02-01')).status).toBe(422)
  })

  it('computes Weighted In, Sub, U/ Today, Outstanding in DAILY mode and respects includeOpen', async () => {
    const prevDate = reportDayOf(new Date(Date.now() - 86_400_000))

    // Prior day completed weighing: gross 20000 - tare 10000 = net 10000
    await weighedOn(prevDate, 'DO-GOODS-01', '20000', '10000')

    // Today completed #1: gross 22000 - tare 10000 = net 12000
    await weighedOn(today, 'DO-GOODS-01', '22000', '10000')

    // Today completed #2: gross 18000 - tare 10000 = net 8000
    await weighedOn(today, 'DO-GOODS-01', '18000', '10000')

    // Today OPEN weighing (Truk Gantung)
    await weighedOn(today, 'DO-GOODS-01', '25000', null)

    const closedOnly = await goods(
      `from=${today}&to=${today}&direction=INBOUND&plateRegion=ALL&reportType=DAILY`,
    )

    expect(closedOnly.status).toBe(200)
    expect(closedOnly.body.data.rows).toHaveLength(2)

    expect(closedOnly.body.data.rows[0]).toMatchObject({
      doNumber: 'DO-GOODS-01',
      poNumber: '1001027934/00010',
      wbCode: 'WB1',
      yellowPlate: true,
      partyKg: '50000',
      weightedInKg: '10000',
      factoryNetKg: '12000',
      subTotalKg: '12000',
      uTodayKg: '22000',
      outstandingKg: '28000',
    })

    expect(closedOnly.body.data.rows[1]).toMatchObject({
      doNumber: 'DO-GOODS-01',
      partyKg: '50000',
      weightedInKg: '10000',
      factoryNetKg: '8000',
      subTotalKg: '20000',
      uTodayKg: '30000',
      outstandingKg: '20000',
    })

    const withOpen = await goods(
      `from=${today}&to=${today}&direction=INBOUND&plateRegion=ALL&reportType=DAILY&includeOpen=true`,
    )

    expect(withOpen.status).toBe(200)
    expect(withOpen.body.data.rows).toHaveLength(3)

    const doDetails = await goods(
      `from=${today}&to=${today}&direction=INBOUND&plateRegion=ALL&reportType=DO_DETAILS`,
    )

    expect(doDetails.status).toBe(200)
    expect(doDetails.body.data.rows).toHaveLength(1)

    expect(doDetails.body.data.rows[0]).toMatchObject({
      doNumber: 'DO-GOODS-01',
      truckCount: 2,
      weightedInKg: '10000',
      factoryNetKg: '20000',
      subTotalKg: '20000',
      uTodayKg: '30000',
      outstandingKg: '20000',
    })
  })
})

describe('a truck with several DOs', () => {
  let agent: TestAgent
  const get = (path: string) => agent.get(`/api/reports/${path}`).set('Origin', ORIGIN)
  const period = `from=${today}&to=${today}`

  /** Weighs a truck in at 12,530 kg and out at 4,160 kg; DO-MULTI-1 has room for 7,901 kg of the 8,370 kg. */
  async function weighed(
    dos: RegistrationCreateInput['dos'],
    overrides: Partial<RegistrationCreateInput> = {},
  ) {
    const created = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(
        registration({
          dos,
          ...overrides,
        }),
      )

    expect(created.status, JSON.stringify(created.body)).toBe(201)

    const id = created.body.data.id as string

    const first = await agent
      .post(`/api/weighbridge/${id}/first`)
      .set('Origin', ORIGIN)
      .send({ weightKg: '12530' })

    expect(first.status, JSON.stringify(first.body)).toBe(200)

    await prisma.registration.update({
      where: { id },
      data: { stageCode: 'wb_out' },
    })

    const second = await agent
      .post(`/api/weighbridge/${id}/second`)
      .set('Origin', ORIGIN)
      .send({
        weightKg: '4160',
        qualities: [
          {
            code: 'FFA',
            factoryValue: '4.720',
          },
        ],
      })

    expect(second.status, JSON.stringify(second.body)).toBe(200)

    return id
  }

  const twoDos = (second: Partial<NonNullable<RegistrationCreateInput['dos']>[number]> = {}) => [
    {
      transactionCode: 'BEL',
      doNumber: 'DO-MULTI-1',
      factoryNet: '7920',
    },
    {
      transactionCode: 'BEL',
      doNumber: 'DO-MULTI-2',
      factoryNet: '470',
      ...second,
    },
  ]

  beforeEach(async () => {
    await resetOperators('rptmulti_')
    await prisma.registration.deleteMany({})
    await seedSapMasters()

    await masterService.backfill(
      'contract',
      [
        {
          doNumber: 'DO-MULTI-1',
          transactionCode: 'BEL',
          commodityCode: '8010-10.11102',
          relationCode: 'AT11002698',
          quantityKg: '7901',
        },
        {
          doNumber: 'DO-MULTI-2',
          transactionCode: 'BEL',
          commodityCode: '8010-10.11102',
          relationCode: 'AT11002698',
          quantityKg: '100000',
        },
      ],
      new Date(),
    )

    await createOperator('rptmulti_operator')
    agent = await signIn('rptmulti_operator')
  })

  afterAll(async () => {
    await prisma.registration.deleteMany({})

    await prisma.contract.deleteMany({
      where: {
        doNumber: { startsWith: 'DO-MULTI-' },
      },
    })

    await resetOperators('rptmulti_')
  })

  it('splits gross, tare and net over the DOs as WB.NET does, and the rows add up to the truck', async () => {
    await weighed(twoDos(), {
      hasOtherPartyWeight: true,
      otherPartyReference: 'EXT-MULTI-1',
      otherPartyWeighedAt: `${today}T06:00:00.000Z`,
      otherPartyGross: '12590',
      otherPartyTare: '4200',
    })

    const { rows, totals } = (await get(`weighing-list?${period}`)).body.data

    expect(rows).toEqual([
      expect.objectContaining({
        doNumber: 'DO-MULTI-1',
        otherPartyGrossKg: '12120',
        otherPartyTareKg: '4200',
        otherPartyNetKg: '7920',
        factoryGrossKg: '12061',
        factoryTareKg: '4160',
        factoryReceivedKg: '7901',
        factoryNetKg: '7901',
        diffKg: '-19',
        diffPercent: '-0.24',
      }),
      expect.objectContaining({
        referenceNumber: `${rows[0].referenceNumber}AA`,
        doNumber: 'DO-MULTI-2',
        otherPartyGrossKg: '470',
        otherPartyTareKg: '0',
        otherPartyNetKg: '470',
        factoryGrossKg: '469',
        factoryTareKg: '0',
        factoryReceivedKg: '469',
        factoryNetKg: '469',
        diffKg: '-1',
        diffPercent: '-0.21',
      }),
    ])

    expect(totals).toMatchObject({
      otherPartyGrossKg: '12590',
      otherPartyNetKg: '8390',
      factoryGrossKg: '12530',
      factoryTareKg: '4160',
      factoryNetKg: '8370',
    })
  })

  it('never shows the mill net typed at registration as the weight of this plant', async () => {
    const created = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(
        registration({
          dos: twoDos(),
        }),
      )

    expect(created.status).toBe(201)

    const { rows } = (await get(`weighing-list?${period}&includeNotWeighed=true`)).body.data

    expect(rows).toHaveLength(2)

    for (const row of rows)
      expect(row).toMatchObject({
        status: 'NOT_WEIGHED',
        otherPartyNetKg: null,
        factoryNetKg: null,
      })
  })

  it('leaves the sender net empty when the typed mill nets do not add up to the ticket', async () => {
    await weighed(twoDos({ factoryNet: '' }), {
      hasOtherPartyWeight: true,
      otherPartyReference: 'EXT-MULTI-2',
      otherPartyWeighedAt: `${today}T06:00:00.000Z`,
      otherPartyGross: '12590',
      otherPartyTare: '4200',
    })

    const { rows } = (await get(`weighing-list?${period}`)).body.data

    expect(rows.map((row: { otherPartyNetKg: string | null }) => row.otherPartyNetKg)).toEqual([
      null,
      null,
    ])

    expect(rows.map((row: { factoryNetKg: string }) => row.factoryNetKg)).toEqual(['7901', '469'])
  })

  it('counts only the share of each DO as used on it', async () => {
    // Nothing typed at registration: the report used to count 0 kg for both DOs.
    await weighed(
      twoDos().map((line) => ({
        ...line,
        factoryNet: '',
      })),
    )

    const { rows, totals } = (
      await get(
        `outstanding-do?reportType=GOOD_RECEIVE&doNumberFrom=DO-MULTI-1&doNumberTo=DO-MULTI-2&currentDate=${today}`,
      )
    ).body.data

    expect(rows).toEqual([
      expect.objectContaining({
        doNumber: 'DO-MULTI-1',
        netQtyKg: '7901',
        totalMtdKg: '7901',
        outstandingKg: '0',
      }),
      expect.objectContaining({
        doNumber: 'DO-MULTI-2',
        netQtyKg: '469',
        totalMtdKg: '469',
        outstandingKg: '99531',
      }),
    ])

    expect(totals.netQtyKg).toBe('8370')
  })

  it('takes the deduction of a DO from its own share', async () => {
    await weighed(twoDos({ deductionKg: '69' }))

    const { rows, totals } = (
      await get(`la1?${period}&commodityCode=8010-10.11102&relationCode=AT11002698`)
    ).body.data

    expect(rows).toEqual([
      expect.objectContaining({
        receivedKg: '7901',
        deductionKg: '0',
        netKg: '7901',
        netUpToDateKg: '7901',
      }),
      expect.objectContaining({
        grossKg: '469',
        tareKg: '0',
        receivedKg: '469',
        deductionKg: '69',
        netKg: '400',
        netUpToDateKg: '8301',
      }),
    ])

    expect(totals).toMatchObject({
      grossKg: '12530',
      tareKg: '4160',
      receivedKg: '8370',
      deductionKg: '69',
      netKg: '8301',
    })
  })

  it('counts one truck in the goods report, with the quantity left on each DO', async () => {
    await weighed(twoDos())

    for (const reportType of ['DAILY', 'DO_DETAILS']) {
      const { rows, totals } = (
        await get(`goods?${period}&plateRegion=ALL&reportType=${reportType}`)
      ).body.data

      expect(
        rows.map((row: { doNumber: string; factoryNetKg: string; outstandingKg: string }) => [
          row.doNumber,
          row.factoryNetKg,
          row.outstandingKg,
        ]),
      ).toEqual([
        ['DO-MULTI-1', '7901', '0'],
        ['DO-MULTI-2', '469', '99531'],
      ])

      expect(totals).toMatchObject({
        truckCount: 1,
        factoryNetKg: '8370',
      })
    }
  })

  it('lists every DO in the QC report with the QC of the truck', async () => {
    await weighed(twoDos(), {
      qualities: [
        {
          code: 'FFA',
          estateValue: '4.700',
        },
      ],
    })

    const qc = async (query = '') =>
      (await get(`qc?direction=INBOUND&useDateFilter=true&${period}${query}`)).body.data

    const { groups } = await qc()
    const rows = groups[0].rows

    expect(rows.map((row: { doNumber: string }) => row.doNumber)).toEqual([
      'DO-MULTI-1',
      'DO-MULTI-2',
    ])

    expect(rows[1].referenceNumber).toBe(`${rows[0].referenceNumber}AA`)

    for (const row of rows)
      expect(row.qualities.FFA).toMatchObject({
        estateValue: '4.700',
        factoryValue: '4.720',
      })

    expect((await qc('&doNumber=DO-MULTI-2')).rowCount).toBe(1)
  })
})

describe('report days', () => {
  let agent: TestAgent

  beforeAll(async () => {
    await resetOperators('rptday_')
    await prisma.registration.deleteMany({})
    await seedSapMasters()
    await createOperator('rptday_operator')
    agent = await signIn('rptday_operator')
  })

  afterAll(async () => {
    await prisma.registration.deleteMany({})
    await resetOperators('rptday_')
  })

  it('puts a truck registered before 07:00 WIB on the report day before, in the filter and on its row', async () => {
    const created = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(registration({}))

    expect(created.status).toBe(201)

    await prisma.registration.update({
      where: { id: created.body.data.id as string },
      data: {
        registeredAt: new Date('2026-03-11T03:30:00+07:00'),
      },
    })

    const rowsOn = async (day: string) =>
      (
        await agent
          .get(`/api/reports/weighing-list?from=${day}&to=${day}&includeNotWeighed=true`)
          .set('Origin', ORIGIN)
      ).body.data.rows as { reportDate: string }[]

    expect((await rowsOn('2026-03-10')).map((row) => row.reportDate)).toEqual(['2026-03-10'])
    expect(await rowsOn('2026-03-11')).toHaveLength(0)
  })

  it('keeps a truck weighed after midnight when the goods report starts at 07:00', async () => {
    const created = await agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(registration({}))

    const id = created.body.data.id as string

    await agent
      .post(`/api/weighbridge/${id}/first`)
      .set('Origin', ORIGIN)
      .send({ weightKg: '30000' })

    await prisma.weighing.update({
      where: { registrationId: id },
      data: {
        reportDate: new Date('2026-03-10T00:00:00.000Z'),
        firstWeighedAt: new Date('2026-03-11T03:30:00+07:00'),
      },
    })

    const res = await agent
      .get(
        '/api/reports/goods?from=2026-03-10&to=2026-03-10&timeFrom=07:00&plateRegion=ALL&includeOpen=true',
      )
      .set('Origin', ORIGIN)

    expect(res.body.data.rows).toHaveLength(1)
  })
})
