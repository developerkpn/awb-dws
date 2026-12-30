import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import app from '../src/app'
import { env } from '../src/config/env'
import { prisma } from '../src/config/prisma'
import upstreamRepository from '../src/modules/upstream/upstream.repository'
import type { ZwbParkRow } from '../src/types/upstream'
import {
  createOperator,
  DRIVER_PHOTO,
  ORIGIN,
  resetOperators,
  seedSapMasters,
  signIn,
} from './helpers'

const SO_TICKET = 'SWS2AL26000001'

const ticketRow = (overrides: Partial<ZwbParkRow> = {}): ZwbParkRow => ({
  WB_TICKET: SO_TICKET,
  INDC: 'O',
  MWERKS: 'WS2A',
  MWERKS_TO: null,
  WBDATE_OUT: '16.09.2026',
  WBTIME_OUT: '16:31:05',
  CPLATE: 'KB 1234  XY',
  DNAME: '0008-1529-0110',
  TRANSP_CODE: 'BMS',
  ESTNAM: 'WEST ESTATE',
  SEALNO: null,
  VBELN_1: '1171100059',
  EBELN_STO: null,
  GROSS_QTY: 17000,
  TARRE_QTY: 5000,
  NETBG_QTY: 12000,
  GL_GRAD: null,
  NETAG_QTY: 12000,
  FFA: 3.2,
  MOIST: 0.15,
  DIRT: 0.2,
  DOBI: null,
  BROKEN: null,
  ...overrides,
})

const TICKETS: Record<string, ZwbParkRow> = {
  [SO_TICKET]: ticketRow(),
  TWS2AL26000002: ticketRow({
    WB_TICKET: 'TWS2AL26000002',
    MWERKS_TO: 'TH2G',
    VBELN_1: null,
    EBELN_STO: '4500000777',
  }),
  TWS2AL26000003: ticketRow({
    WB_TICKET: 'TWS2AL26000003',
    MWERKS_TO: 'EUPS',
    VBELN_1: null,
    EBELN_STO: '4500000777',
    CPLATE: 'XX 1 XX',
    DNAME: 'NOBODY',
    TRANSP_CODE: 'NOPE',
    GROSS_QTY: null,
  }),
  SWS2AL26000006: ticketRow({
    WB_TICKET: 'SWS2AL26000006',
    GL_GRAD: 386,
    NETAG_QTY: 11614,
  }),
  SWS2AL26000005: ticketRow({
    WB_TICKET: 'SWS2AL26000005',
    DNAME: '1931-9602-000142',
  }),
  FTH2AA26000004: ticketRow({
    WB_TICKET: 'FTH2AA26000004',
    INDC: 'I',
    MWERKS: 'TH2A',
  }),
}

describe('registration from a code the driver brings', () => {
  let agent: TestAgent
  const plants = env.SITE_SAP_PLANTS

  const lookup = (code: string) =>
    agent.get(`/api/registrations/lookup?code=${encodeURIComponent(code)}`)

  const register = (
    source: string,
    sourceCode: string,
    cardNumber: string,
    transporter: Record<string, string> = {},
  ) =>
    agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send({
        source,
        sourceCode,
        cardNumber,
        driverPhoto: DRIVER_PHOTO,
        plateNumber: 'KB 1234 XY',
        licenseNumber: '000815290110',
        hasOtherPartyWeight: false,
        ...transporter,
        dos: [
          {
            transactionCode: 'BEL',
            doNumber: '1171100059',
          },
        ],
      })

  beforeAll(async () => {
    await resetOperators('lookuptest_')
    await seedSapMasters()

    const contracts = [
      ['1171100059', null],
      ['LOOKUP-STO-1', '4500000777'],
      ['LOOKUP-STO-2', '4500000777'],
    ] as const

    for (const [doNumber, stoNumber] of contracts) {
      await prisma.contract.upsert({
        where: {
          doNumber_source: {
            doNumber,
            source: 'SAP',
          },
        },
        create: {
          doNumber,
          stoNumber,
          transactionCode: 'BEL',
          commodityCode: '8010-10.11102',
          relationCode: 'AT11002698',
          estateCode: 'EUK',
        },
        update: {
          stoNumber,
          isClosed: false,
          isActive: true,
        },
      })
    }

    await prisma.registration.updateMany({
      where: {
        OR: [
          {
            sourceCode: {
              in: Object.keys(TICKETS),
            },
          },
          {
            cardNumber: { startsWith: 'LOOKUP-CARD-' },
          },
        ],
      },
      data: { status: 'CANCELLED' },
    })

    env.SITE_SAP_PLANTS = 'EUPS, EUP_LG'
    await createOperator('lookuptest_gate')
    agent = await signIn('lookuptest_gate')
  })

  afterAll(() => {
    env.SITE_SAP_PLANTS = plants
    vi.restoreAllMocks()
  })

  it('says so when this plant cannot read SAPBRIDGE yet', async () => {
    // A developer's .env may hold a real login; this test never reaches Oracle.
    const username = env.SAP_ORACLE_USERNAME

    env.SAP_ORACLE_USERNAME = undefined
    const response = await lookup(SO_TICKET)

    env.SAP_ORACLE_USERNAME = username

    expect(response.status).toBe(503)
    expect(response.body.error).toBe('Upstream tickets cannot be read on this plant yet')
  })

  describe('with SAPBRIDGE', () => {
    beforeAll(() => {
      vi.spyOn(upstreamRepository, 'ticket').mockImplementation(
        async (code) => TICKETS[code] ?? null,
      )
    })

    it('fills the truck, driver, DO, ticket weights and estate QC from a dispatch ticket', async () => {
      const response = await lookup(' sws2al26000001 ')

      expect(response.status).toBe(200)

      const prefill = response.body.data

      expect(prefill).toMatchObject({
        source: 'UPSTREAM',
        code: SO_TICKET,
        title: `Upstream ticket ${SO_TICKET} from plant WS2A, estate WEST ESTATE`,
        fieldNotes: {},
        notes: [],
      })

      expect(prefill.values).toMatchObject({
        plateNumber: 'KB 1234 XY',
        transporterCode: 'BMS',
        transporterName: 'Bina Mitra Sejahtera',
        licenseNumber: '000815290110',
        driverName: 'AGIL HASAN',
        hasOtherPartyWeight: true,
        otherPartyReference: SO_TICKET,
        otherPartyWeighedAt: '2026-09-16T09:31:05.000Z',
        otherPartyGross: '17000',
        otherPartyTare: '5000',
        qualities: [
          {
            code: 'FFA',
            estateValue: '3.2',
          },
          {
            code: 'M&I',
            estateValue: '0.35',
          },
        ],
      })

      expect(prefill.values.dos).toEqual([
        expect.objectContaining({
          doNumber: '1171100059',
          transactionCode: 'BEL',
          transactionName: 'PEMBELIAN',
          commodityName: 'CRUDE PALM OIL FFA 3.5-5',
          relationName: 'PT. SAWIT MAKMUR SEJAHTERA',
          estate: 'PLANT EUP KIJING',
          factoryNet: '12000',
        }),
      ])
    })

    it('shows the net before deduction and the deduction of the ticket, also when empty', async () => {
      const graded = await lookup('SWS2AL26000006')
      const plain = await lookup('SWS2AL26000005')

      expect(graded.body.data.originTicket).toMatchObject({
        netBeforeDeductionKg: 12000,
        deductionKg: 386,
        netKg: 11614,
      })

      expect(graded.body.data.values.dos[0].factoryNet).toBe('11614')
      expect(graded.body.data.values.otherPartyDeduction).toBe('386')
      expect(plain.body.data.values.otherPartyDeduction).toBe('')

      expect(plain.body.data.originTicket).toMatchObject({
        netBeforeDeductionKg: 12000,
        deductionKg: null,
        netKg: 12000,
      })
    })

    it('refuses a ticket that is not a dispatch, or a dispatch for another plant', async () => {
      const inbound = await lookup('FTH2AA26000004')
      const elsewhere = await lookup('TWS2AL26000002')

      expect([inbound.status, elsewhere.status]).toEqual([422, 422])

      expect(inbound.body.error).toBe(
        'Ticket FTH2AA26000004 is not a dispatch of plant TH2A; scan the ticket the truck left with',
      )

      expect(elsewhere.body.error).toBe('Ticket TWS2AL26000002 is for plant TH2G, not this plant')
    })

    it('leaves unknown masters, several matching DOs and missing weights to the operator', async () => {
      const response = await lookup('TWS2AL26000003')

      expect(response.status).toBe(200)

      expect(response.body.data.fieldNotes).toEqual({
        plateNumber: 'Truck XX 1 XX on the ticket is not in the truck master; pick the truck.',
        licenseNumber: 'The ticket names driver NOBODY; pick the driver licence.',
        dos: 'DOs LOOKUP-STO-1, LOOKUP-STO-2 all match 4500000777; add the right one.',
        hasOtherPartyWeight:
          'The ticket weights are incomplete; enter the other-party ticket by hand.',
      })

      expect(response.body.data.notes).toEqual([])

      expect(response.body.data.values).toMatchObject({
        plateNumber: '',
        licenseNumber: '',
        transporterCode: 'NOPE',
        transporterName: '',
        otherPartyGross: '',
        dos: [],
      })

      expect(response.body.data.values).not.toHaveProperty('hasOtherPartyWeight')

      // No single DO yet: nothing is filled, but the ticket's values wait for the DO the operator picks.
      expect(response.body.data.values.qualities).toEqual([])

      expect(response.body.data.originTicket.qualities).toEqual([
        {
          code: 'FFA',
          estateValue: '3.2',
        },
        {
          code: 'M&I',
          estateValue: '0.35',
        },
        {
          code: 'WATER',
          estateValue: '0.15',
        },
      ])
    })

    it('names a licence on the ticket that the driver master does not have', async () => {
      const response = await lookup('SWS2AL26000005')

      expect(response.status).toBe(200)

      expect(response.body.data.fieldNotes).toEqual({
        licenseNumber:
          'Driver licence 1931-9602-000142 on the ticket is not in the driver master; pick the driver.',
      })

      expect(response.body.data.values.licenseNumber).toBe('')
    })

    it('answers 404 for a number that is no ticket', async () => {
      const response = await lookup('NOPE0000')

      expect(response.status).toBe(404)
      expect(response.body.error).toBe('No upstream weighbridge ticket NOPE0000')
    })

    it('saves a transporter code the master does not have only from a staging ticket', async () => {
      const transporter = {
        transporterCode: 'T0000026',
        transporterName: 'TYPED BY A CLIENT',
      }

      const manual = await register('MANUAL', '', 'LOOKUP-CARD-3', transporter)

      expect(manual.status).toBe(422)

      expect(manual.body.details.transporterCode).toEqual([
        'Transporter is not in the SAP transporter master',
      ])

      const saved = await register('UPSTREAM', 'SWS2AL26000006', 'LOOKUP-CARD-3', transporter)

      expect(saved.status).toBe(201)

      const row = await prisma.registration.findUniqueOrThrow({
        where: { id: saved.body.data.id },
        select: {
          transporterCode: true,
          transporterName: true,
        },
      })

      expect(row).toEqual({
        transporterCode: 'T0000026',
        transporterName: null,
      })

      await prisma.registration.update({
        where: { id: saved.body.data.id },
        data: { status: 'CANCELLED' },
      })
    })

    it('lets one ticket fill only one registration that is not cancelled', async () => {
      const first = await register('UPSTREAM', SO_TICKET, 'LOOKUP-CARD-1')

      expect(first.status).toBe(201)

      const saved = await prisma.registration.findUniqueOrThrow({
        where: { id: first.body.data.id },
        select: {
          source: true,
          sourceCode: true,
        },
      })

      expect(saved).toEqual({
        source: 'UPSTREAM',
        sourceCode: SO_TICKET,
      })

      const event = await prisma.journeyEvent.findFirstOrThrow({
        where: {
          registrationId: first.body.data.id,
          event: 'REGISTERED',
        },
      })

      expect(JSON.parse(event.detail ?? '{}')).toMatchObject({
        source: 'UPSTREAM',
        sourceCode: SO_TICKET,
      })

      const again = await lookup(SO_TICKET)
      const second = await register('UPSTREAM', SO_TICKET, 'LOOKUP-CARD-2')

      expect(again.status).toBe(409)

      expect(again.body.error).toBe(
        `Code ${SO_TICKET} is already on ${first.body.data.number} (KB 1234 XY); open that registration instead`,
      )

      expect(second.status).toBe(422)

      expect(second.body.details.sourceCode).toEqual([
        `Code ${SO_TICKET} is already on ${first.body.data.number} (KB 1234 XY)`,
      ])

      await prisma.registration.update({
        where: { id: first.body.data.id },
        data: { status: 'CANCELLED' },
      })

      expect((await lookup(SO_TICKET)).status).toBe(200)
    })

    it('needs the code when the form says it came from one, and drops it on a manual form', async () => {
      const missing = await register('UPSTREAM', '', 'LOOKUP-CARD-3')
      const manual = await register('MANUAL', 'IGNORED-CODE', 'LOOKUP-CARD-4')

      expect(missing.status).toBe(422)
      expect(missing.body.details.sourceCode).toEqual(['Scan or type the code again'])
      expect(manual.status).toBe(201)

      const saved = await prisma.registration.findUniqueOrThrow({
        where: { id: manual.body.data.id },
        select: {
          source: true,
          sourceCode: true,
        },
      })

      expect(saved).toEqual({
        source: 'MANUAL',
        sourceCode: null,
      })

      await prisma.registration.update({
        where: { id: manual.body.data.id },
        data: { status: 'CANCELLED' },
      })
    })
  })

  it('needs a sign-in', async () => {
    const response = await request(app).get('/api/registrations/lookup?code=ABC')

    expect(response.status).toBe(401)
  })
})
