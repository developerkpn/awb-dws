import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import type { PreregTruck, PreregTruckLine } from '@awb/contracts'
import app from '../src/app'
import { prisma } from '../src/config/prisma'
import { PLANT_UTC_OFFSET_MS } from '../src/lib/plant-time'
import {
  createOperator,
  DRIVER_PHOTO,
  ORIGIN,
  resetOperators,
  seedSapMasters,
  signIn,
} from './helpers'

const TODAY = new Date(Date.now() + PLANT_UTC_OFFSET_MS).toISOString().slice(0, 10)
const BEL_NUMBER = 'BEL-20261217-0A1B2C3D'

const CODES = [
  'PR-MX7Q2K9D',
  'PR-BE1AAAAA',
  'PR-BE2BBBBB',
  'PR-BE3CCCCC',
  'PR-BE4DDDDD',
  'PR-J95EEEEE',
  'PR-CANCE701',
  'PR-HPEND001',
]

const line = (overrides: Partial<PreregTruckLine>): PreregTruckLine => ({
  lineId: randomUUID(),
  documentNumber: 'PRL-DO-1',
  documentItem: null,
  contractNumber: null,
  stoNumber: null,
  material: '8010-10.10010',
  description: 'CPO',
  sapPlant: 'EU21',
  quantity: '15000',
  uom: 'KG',
  loadingNoteNumber: null,
  ...overrides,
})

const truck = (overrides: Partial<PreregTruck>): PreregTruck => ({
  truckCode: 'PR-MX7Q2K9D',
  siteId: 'dev-site',
  kind: 'JUL',
  status: 'READY',
  registrationNumber: 'JUL-11111111-2222-3333-4444-555555555555',
  partner: {
    code: 'CU00010000',
    name: 'PT Customer Fixture',
  },
  driverLicenseNumber: '000815290110',
  driverName: 'Andre',
  plateNumber: 'KB 1234 XY',
  loadingDate: TODAY,
  mediaTransport: 'T',
  remark: null,
  lines: [line({})],
  changedAt: '2026-12-17T03:00:00.000Z',
  ...overrides,
})

const belTruck = (code: string, plateNumber: string) =>
  truck({
    truckCode: code,
    kind: 'BEL',
    registrationNumber: BEL_NUMBER,
    partner: {
      code: 'AT21000006',
      name: 'Jatimjaya Perkasa PT.',
    },
    plateNumber,
    lines: [
      line({
        documentNumber: '4500000901',
        documentItem: '00010',
      }),
    ],
  })

async function store(value: PreregTruck) {
  const data = {
    kind: value.kind,
    status: value.status,
    registrationNumber: value.registrationNumber,
    partnerCode: value.partner.code,
    partnerName: value.partner.name,
    driverLicenseNumber: value.driverLicenseNumber,
    driverName: value.driverName,
    plateNumber: value.plateNumber,
    loadingDate: value.loadingDate,
    payload: JSON.stringify(value),
    sequenceNumber: 1,
    changedAt: new Date(value.changedAt),
  }

  await prisma.preregTruck.upsert({
    where: { truckCode: value.truckCode },
    create: {
      truckCode: value.truckCode,
      ...data,
    },
    update: data,
  })
}

describe('registration from a pre-registration code', () => {
  let agent: TestAgent

  const lookup = (code: string) =>
    agent.get(`/api/registrations/lookup?code=${encodeURIComponent(code)}`)

  const register = (sourceCode: string, cardNumber: string) =>
    agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send({
        source: 'PREREG',
        sourceCode,
        cardNumber,
        driverPhoto: DRIVER_PHOTO,
        plateNumber: 'KB 1234 XY',
        licenseNumber: '000815290110',
        hasOtherPartyWeight: false,
        dos: [
          {
            transactionCode: 'BEL',
            doNumber: 'PRL-BEL-1',
          },
        ],
      })

  beforeAll(async () => {
    await resetOperators('prereglookup_')
    await seedSapMasters()

    const contracts: {
      doNumber: string
      contractNumber: string | null
      poNumber?: string | null
      poItem?: string | null
      soNumber?: string | null
      transactionCode: string
    }[] = [
      {
        doNumber: 'PRL-DO-1',
        contractNumber: null,
        transactionCode: 'JUL',
      },
      {
        doNumber: 'PRL-DO-2',
        contractNumber: null,
        transactionCode: 'JUL',
      },
      {
        doNumber: '1001100999/10',
        contractNumber: null,
        soNumber: '1001100999',
        transactionCode: 'JUL',
      },
      {
        doNumber: 'PRL-BEL-1',
        contractNumber: '4500000901',
        transactionCode: 'BEL',
      },
      {
        doNumber: 'PRL-BEL-PO1',
        contractNumber: null,
        poNumber: '1001099001',
        poItem: '1',
        transactionCode: 'BEL',
      },
      {
        doNumber: 'PRL-BEL-PO2',
        contractNumber: null,
        poNumber: '1001099001',
        poItem: '2',
        transactionCode: 'BEL',
      },
      {
        doNumber: 'PRL-BEL-DUPA',
        contractNumber: null,
        poNumber: '1001099002',
        poItem: '1',
        transactionCode: 'BEL',
      },
      {
        doNumber: 'PRL-BEL-DUPB',
        contractNumber: null,
        poNumber: '1001099002',
        poItem: '1',
        transactionCode: 'BEL',
      },
    ]

    for (const row of contracts)
      await prisma.contract.upsert({
        where: {
          doNumber_source: {
            doNumber: row.doNumber,
            source: 'SAP',
          },
        },
        create: {
          doNumber: row.doNumber,
          contractNumber: row.contractNumber,
          poNumber: row.poNumber ?? null,
          poItem: row.poItem ?? null,
          soNumber: row.soNumber ?? null,
          transactionCode: row.transactionCode,
          commodityCode: '8010-10.11102',
          relationCode: 'AT11002698',
          estateCode: 'EUK',
        },
        update: {
          contractNumber: row.contractNumber,
          poNumber: row.poNumber ?? null,
          poItem: row.poItem ?? null,
          soNumber: row.soNumber ?? null,
          transactionCode: row.transactionCode,
          isClosed: false,
          isActive: true,
        },
      })

    await prisma.registration.updateMany({
      where: {
        OR: [
          {
            sourceCode: { in: CODES },
          },
          {
            cardNumber: { startsWith: 'PRL-CARD-' },
          },
        ],
      },
      data: { status: 'CANCELLED' },
    })

    await createOperator('prereglookup_gate')
    agent = await signIn('prereglookup_gate')
  })

  beforeEach(async () => {
    vi.restoreAllMocks()

    await prisma.preregTruck.deleteMany({
      where: {
        truckCode: { in: CODES },
      },
    })
  })

  afterAll(async () => {
    vi.restoreAllMocks()

    await prisma.preregTruck.deleteMany({
      where: {
        truckCode: { in: CODES },
      },
    })
  })

  it('fills a multi-DO JUL truck in the order the customer entered its DOs', async () => {
    await store(
      truck({
        lines: [
          line({
            documentNumber: 'PRL-DO-2',
            loadingNoteNumber: '0080000002',
          }),
          line({
            documentNumber: 'PRL-DO-1',
            loadingNoteNumber: '0080000001',
          }),
        ],
      }),
    )

    const response = await lookup('pr-mx7q2k9d')

    expect(response.status, JSON.stringify(response.body)).toBe(200)

    expect(response.body.data).toMatchObject({
      source: 'PREREG',
      code: 'PR-MX7Q2K9D',
      title: 'JUL pre-registration truck PR-MX7Q2K9D for PT Customer Fixture, 2 DOs',
      fieldNotes: {},
      notes: [],
      values: {
        plateNumber: 'KB 1234 XY',
        transporterCode: 'BMS',
        licenseNumber: '000815290110',
        otherPartyReference: '',
        dos: [
          {
            doNumber: 'PRL-DO-2',
            transactionCode: 'JUL',
            loadingNoteNumber: '0080000002',
            overDeliveryPercent: '',
          },
          {
            doNumber: 'PRL-DO-1',
            loadingNoteNumber: '0080000001',
          },
        ],
      },
    })
  })

  it('finds a BEL PO through its contract number and leaves unknown masters to the operator', async () => {
    await store({
      ...belTruck('PR-BE1AAAAA', 'XX 9 XX'),
      driverLicenseNumber: '999',
      loadingDate: '2026-01-02',
    })

    const response = await lookup('PR-BE1AAAAA')

    expect(response.status).toBe(200)

    expect(response.body.data.values.dos.map((row: { doNumber: string }) => row.doNumber)).toEqual([
      'PRL-BEL-1',
    ])

    expect(response.body.data.values).toMatchObject({
      plateNumber: '',
      licenseNumber: '',
    })

    expect(response.body.data.fieldNotes).toEqual({
      plateNumber:
        'Truck XX 9 XX from pre-registration is not in the truck master; pick the truck.',
      licenseNumber:
        'Driver licence 999 from pre-registration is not in the driver master; pick the driver.',
    })

    expect(response.body.data.notes).toEqual([
      'The planned loading date is 2026-01-02; check the truck is expected today.',
    ])
  })

  it('matches a BEL truck by PO number and normalised item, and asks when several DOs share one PO', async () => {
    await store(
      truck({
        truckCode: 'PR-BE3CCCCC',
        kind: 'BEL',
        registrationNumber: BEL_NUMBER,
        lines: [
          line({
            documentNumber: '1001099001',
            documentItem: '00001',
          }),
        ],
      }),
    )

    const matched = await lookup('PR-BE3CCCCC')

    expect(matched.status).toBe(200)
    expect(matched.body.data.fieldNotes).toEqual({})

    expect(matched.body.data.values.dos).toEqual([
      expect.objectContaining({
        doNumber: 'PRL-BEL-PO1',
        poNumber: '1001099001',
        poItem: '1',
        transactionCode: 'BEL',
      }),
    ])

    await store(
      truck({
        truckCode: 'PR-BE4DDDDD',
        kind: 'BEL',
        registrationNumber: BEL_NUMBER,
        lines: [
          line({
            documentNumber: '1001099002',
            documentItem: '00001',
          }),
        ],
      }),
    )

    const ambiguous = await lookup('PR-BE4DDDDD')

    expect(ambiguous.status).toBe(200)
    expect(ambiguous.body.data.values.dos).toEqual([])

    expect(ambiguous.body.data.fieldNotes.dos).toBe(
      'PO 1001099002 item 00001 matches PRL-BEL-DUPA, PRL-BEL-DUPB; pick the right PO/DO.',
    )

    await store(
      truck({
        truckCode: 'PR-J95EEEEE',
        kind: 'JUL',
        lines: [
          line({
            documentNumber: '1001100999',
            loadingNoteNumber: '0080000099',
          }),
        ],
      }),
    )

    const julBySo = await lookup('PR-J95EEEEE')

    expect(julBySo.status).toBe(200)

    expect(julBySo.body.data.values.dos).toEqual([
      expect.objectContaining({
        doNumber: '1001100999/10',
        transactionCode: 'JUL',
        loadingNoteNumber: '0080000099',
      }),
    ])
  })

  it('refuses a cancelled truck on lookup and on save', async () => {
    await store(
      truck({
        truckCode: 'PR-CANCE701',
        status: 'CANCELLED',
      }),
    )

    const response = await lookup('PR-CANCE701')

    expect(response.status).toBe(422)
    expect(response.body.error).toBe('Truck PR-CANCE701 was cancelled in pre-registration')

    const saved = await register('PR-CANCE701', 'PRL-CARD-9')

    expect(saved.status).toBe(422)

    expect(saved.body.details.sourceCode).toEqual([
      'Truck PR-CANCE701 was cancelled in pre-registration',
    ])
  })

  it('asks HO for a code that has not reached the plant', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        success: true,
        data: {
          trucks: [
            truck({
              truckCode: 'PR-HPEND001',
              status: 'PENDING',
            }),
          ],
        },
      }),
    )

    const pending = await lookup('PR-HPEND001')

    expect(pending.status).toBe(422)
    expect(pending.body.error).toBe('Truck PR-HPEND001 has no confirmed loading note yet')
    expect(fetchSpy.mock.calls[0]?.[0].toString()).toContain('code=PR-HPEND001')

    fetchSpy.mockResolvedValue(
      Response.json({
        success: true,
        data: { trucks: [] },
      }),
    )

    const missing = await lookup('PR-HPEND001')

    expect(missing.status).toBe(404)
    expect(missing.body.error).toBe('No pre-registration truck PR-HPEND001 for this plant')
  })

  it('offers the ready trucks of a prereg number and fills the last one directly', async () => {
    await store(belTruck('PR-BE1AAAAA', 'KB 1234 XY'))
    await store(belTruck('PR-BE2BBBBB', 'B 9005 SDC'))

    const choices = await lookup(BEL_NUMBER.toLowerCase())

    expect(choices.status).toBe(200)

    expect(choices.body.data).toEqual({
      number: BEL_NUMBER,
      partnerName: 'Jatimjaya Perkasa PT.',
      trucks: [
        {
          code: 'PR-BE1AAAAA',
          plateNumber: 'KB 1234 XY',
          driverName: 'Andre',
          documents: ['4500000901/00010'],
          loadingDate: TODAY,
        },
        expect.objectContaining({ code: 'PR-BE2BBBBB' }),
      ],
    })

    const first = await register('PR-BE1AAAAA', 'PRL-CARD-1')

    expect(first.status, JSON.stringify(first.body)).toBe(201)

    expect(
      await prisma.registration.findUniqueOrThrow({
        where: { id: first.body.data.id },
        select: {
          source: true,
          sourceCode: true,
        },
      }),
    ).toEqual({
      source: 'PREREG',
      sourceCode: 'PR-BE1AAAAA',
    })

    expect((await lookup('PR-BE1AAAAA')).status).toBe(409)

    const last = await lookup(BEL_NUMBER)

    expect(last.body.data).toMatchObject({
      source: 'PREREG',
      code: 'PR-BE2BBBBB',
    })

    await prisma.registration.updateMany({
      where: { id: first.body.data.id },
      data: { status: 'CANCELLED' },
    })
  })

  it('reads O, I and L typed in a prereg code as 0 and 1, and names a code that cannot exist', async () => {
    await store(truck({ truckCode: 'PR-CANCE701' }))

    const typed = await lookup('PR-CANCE7OI')

    expect(typed.status).toBe(200)
    expect(typed.body.data.code).toBe('PR-CANCE701')

    const wrong = await lookup('PR-CANCEU01')

    expect(wrong.status).toBe(422)

    expect(wrong.body.error).toBe(
      'PR-CANCEU01 is not a pre-registration code; check the characters',
    )
  })

  it('needs a sign-in', async () => {
    expect((await request(app).get('/api/registrations/lookup?code=PR-MX7Q2K9D')).status).toBe(401)
  })
})
