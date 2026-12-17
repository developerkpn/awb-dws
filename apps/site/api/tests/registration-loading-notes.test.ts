import request from 'supertest'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type TestAgent from 'supertest/lib/agent'
import app from '../src/app'
import { env } from '../src/config/env'
import { prisma } from '../src/config/prisma'
import { sapUrl } from '../src/lib/sap'
import {
  createOperator,
  DRIVER_PHOTO,
  ORIGIN,
  resetOperators,
  seedSapMasters,
  signIn,
} from './helpers'

const odata = (results: object[]) =>
  new Response(
    JSON.stringify({
      d: { results },
    }),
    {
      status: 200,
      headers: { 'content-type': 'application/json' },
    },
  )

const delivery = (number: string, plannedKg: string, deliveredKg: string) => ({
  __metadata: { id: number },
  Zdconr: number,
  PlnLfimg: plannedKg,
  LLfimg: deliveredKg,
  Vbeln: '1001100205',
})

/** SAP answers for SO 1001100205: six notes, one deleted, one weighed and one listed twice. */
function fakeSap() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)

    if (url.includes('/OUTDELIVSet'))
      return odata([
        delivery('1000000006534', '7200.000', '0.000'),
        delivery('1000000006533', '6200.000', '0.000'),
        delivery('1000000006530', '5000.000', '4990.500'),
        delivery('1000000006529', '3000.000', '0.000'),
        delivery('1000000006536', '6500.000', '0.000'),
        delivery('1000000006535', '7700.000', '0.000'),
        delivery('1000000006533', '6200.000', '0.000'),
      ])

    if (url.includes('/ZSLIPSet'))
      return odata([
        {
          Vbeln: '1001100205',
          Kwmeng: '30000.000',
          UebtoInv: '2.00',
          UnttoInv: '0.00',
        },
      ])

    if (url.includes('/DOTRXDELETESet'))
      return odata([
        {
          Zdconr: '1000000006529',
          Status: 'D',
          VbelnRef: '1001100205',
        },
      ])

    return new Response('unexpected', { status: 500 })
  })
}

describe('SAP loading notes of a JUL DO', () => {
  let agent: TestAgent
  let cards = 0
  const original = { ...env }

  const url = (doNumber: string) =>
    `/api/registrations/loading-notes?doNumber=${encodeURIComponent(doNumber)}`

  const register = (loadingNoteNumber: string, overDeliveryPercent = '') =>
    agent
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send({
        cardNumber: `NOTE-CARD-${++cards}`,
        driverPhoto: DRIVER_PHOTO,
        plateNumber: 'B 9005 SDC',
        licenseNumber: '000815290110',
        destinationCode: 'REF',
        hasOtherPartyWeight: false,
        dos: [
          {
            transactionCode: 'JUL',
            doNumber: '1001100205/10',
            loadingNoteNumber,
            overDeliveryPercent,
          },
        ],
      })

  beforeAll(async () => {
    await resetOperators('notetest_')
    await seedSapMasters()

    for (const [doNumber, soNumber] of [
      ['1001100205/10', '1001100205'],
      ['1001100280/10', null],
    ] as const) {
      await prisma.contract.upsert({
        where: {
          doNumber_source: {
            doNumber,
            source: 'SAP',
          },
        },
        create: {
          doNumber,
          soNumber,
          transactionCode: 'JUL',
        },
        update: { soNumber },
      })
    }

    await createOperator('notetest_gate')
    agent = await signIn('notetest_gate')

    const held = await register('1000000006534')
    const cancelled = await register('1000000006535')

    expect([held.status, cancelled.status]).toEqual([201, 201])

    await prisma.registration.update({
      where: { id: cancelled.body.data.id },
      data: { status: 'CANCELLED' },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Object.assign(env, original)
  })

  afterAll(() => resetOperators('notetest_'))

  it('needs a session', async () => {
    expect((await request(app).get(url('1001100205/10'))).status).toBe(401)
  })

  it('lists open notes first and marks notes weighed in SAP or on a registration as taken', async () => {
    Object.assign(env, {
      SAP_SERVICE_USERNAME: 'tester',
      SAP_SERVICE_PASSWORD: 'secret',
    })

    const fetchMock = fakeSap()
    const res = await agent.get(url('1001100205/10'))

    expect(res.status).toBe(200)

    expect(res.body.data).toMatchObject({
      doNumber: '1001100205/10',
      salesDocument: '1001100205',
      overDeliveryPercent: 2,
    })

    const notes = res.body.data.notes

    expect(notes.map((note: { number: string }) => note.number)).toEqual([
      '1000000006533',
      '1000000006535',
      '1000000006536',
      '1000000006530',
      '1000000006534',
    ])

    expect(notes[0]).toEqual({
      number: '1000000006533',
      plannedKg: 6200,
      deliveredKg: 0,
      isWeighed: false,
      heldBy: null,
      isAvailable: true,
    })

    expect(notes[1].heldBy).toBeNull()

    expect(notes[3]).toMatchObject({
      deliveredKg: 4990.5,
      isWeighed: true,
      isAvailable: false,
    })

    expect(notes[4]).toMatchObject({
      heldBy: { plateNumber: 'B 9005 SDC' },
      isAvailable: false,
    })

    const calls = fetchMock.mock.calls.map(([input, init]) => ({
      url: new URL(String(input)),
      init,
    }))

    expect(calls.map((call) => call.url.pathname).sort()).toEqual([
      '/sap/opu/odata/sap/ZGW_REGISTRA_SRV/DOTRXDELETESet',
      '/sap/opu/odata/sap/ZGW_REGISTRA_SRV/OUTDELIVSet',
      '/sap/opu/odata/sap/ZGW_REGISTRA_SRV/ZSLIPSet',
    ])

    expect(calls.map((call) => call.url.searchParams.get('$filter')).sort()).toEqual([
      "Vbeln eq '1001100205'",
      "Vbeln eq '1001100205'",
      "VbelnRef eq '1001100205'",
    ])

    for (const call of calls) {
      expect(call.init?.method ?? 'GET').toBe('GET')

      expect(new Headers(call.init?.headers).get('Authorization')).toBe(
        'Basic ' + Buffer.from('tester:secret').toString('base64'),
      )
    }
  })

  it('takes the sales order from the DO number when the DO has no SO', async () => {
    Object.assign(env, {
      SAP_SERVICE_USERNAME: 'tester',
      SAP_SERVICE_PASSWORD: 'secret',
    })

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => odata([]))
    const res = await agent.get(url('1001100280/10'))

    expect(res.status).toBe(200)

    expect(res.body.data).toEqual({
      doNumber: '1001100280/10',
      salesDocument: '1001100280',
      overDeliveryPercent: 0,
      notes: [],
    })

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('1001100280')
  })

  it('refuses unknown, closed or SO-less DOs without asking SAP', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')

    expect((await agent.get(url('NOT-A-DO'))).status).toBe(404)
    expect((await agent.get(url('DO-CLOSED'))).status).toBe(404)

    const noSo = await agent.get(url('DO-2'))

    expect(noSo.status).toBe(422)
    expect(noSo.body.error).toBe('DO DO-2 has no SAP sales order to list loading notes for')
    expect((await agent.get('/api/registrations/loading-notes')).status).toBe(422)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('answers 503 without SAP credentials and 502 when SAP fails', async () => {
    Object.assign(env, {
      SAP_SERVICE_USERNAME: undefined,
      SAP_SERVICE_PASSWORD: undefined,
    })

    expect((await agent.get(url('1001100205/10'))).status).toBe(503)

    Object.assign(env, {
      SAP_SERVICE_USERNAME: 'tester',
      SAP_SERVICE_PASSWORD: 'secret',
    })

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('boom', { status: 500 }))

    const failed = await agent.get(url('1001100205/10'))

    expect(failed.status).toBe(502)
    expect(failed.body.error).toBe('SAP request failed (HTTP 500)')
  })

  it('keeps the SAP plan and DO tolerance of a sale and refuses notes SAP or another truck has', async () => {
    Object.assign(env, {
      SAP_SERVICE_USERNAME: 'tester',
      SAP_SERVICE_PASSWORD: 'secret',
    })

    fakeSap()

    const refusals = {
      NOPE: 'Loading note NOPE is not an open loading note of DO 1001100205/10 in SAP',
      '1000000006529':
        'Loading note 1000000006529 is not an open loading note of DO 1001100205/10 in SAP',
      '1000000006530': 'Loading note 1000000006530 was already weighed in SAP',
    }

    for (const [number, message] of Object.entries(refusals)) {
      const res = await register(number)

      expect(res.status).toBe(422)
      expect(res.body.details.dos).toEqual([message])
    }

    const held = await register('1000000006534')

    expect(held.status).toBe(422)

    expect(held.body.details.dos[0]).toMatch(
      /^Loading note 1000000006534 is already on GP\d{7} \(B 9005 SDC\)$/,
    )

    const saved = await register('1000000006536')

    expect(saved.status).toBe(201)

    const line = await prisma.registrationDo.findFirstOrThrow({
      where: { registrationId: saved.body.data.id },
    })

    expect(line.loadingNotePlannedKg?.toString()).toBe('6500')
    expect(line.overDeliveryPercent?.toString()).toBe('2')

    // The operator may change SAP's tolerance at registration; the journey keeps both.
    const changed = await register('1000000006533', '5')

    expect(changed.status).toBe(201)

    const changedLine = await prisma.registrationDo.findFirstOrThrow({
      where: { registrationId: changed.body.data.id },
    })

    expect(changedLine.overDeliveryPercent?.toString()).toBe('5')

    const registered = await prisma.journeyEvent.findFirstOrThrow({
      where: {
        registrationId: changed.body.data.id,
        event: 'REGISTERED',
      },
    })

    expect(JSON.parse(registered.detail ?? '{}').dos[0]).toMatchObject({
      overDeliveryPercent: '5',
      sapOverDeliveryPercent: '2',
    })

    expect((await register('1000000006999', '101')).body.details.dos).toEqual([
      'The tolerance cannot be more than 100%',
    ])

    // SAP down: the note typed from the driver's papers is kept without a plan (K-64), still once only.
    vi.restoreAllMocks()
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'))

    const typed = await register('1000000006999')

    expect(typed.status).toBe(201)

    const typedLine = await prisma.registrationDo.findFirstOrThrow({
      where: { registrationId: typed.body.data.id },
    })

    expect(typedLine.loadingNotePlannedKg).toBeNull()
    expect((await register('1000000006999')).body.details.dos[0]).toMatch(/is already on GP/)
  })

  it('only builds URLs for SAP sets on the read list', () => {
    expect(() => sapUrl('DOTRXDELDOCSet', "Zdconr eq '1000000006533'")).toThrow(
      'SAP set DOTRXDELDOCSet is not on the read list',
    )

    expect(sapUrl('OUTDELIVSet', "Vbeln eq '1'").pathname).toBe(
      '/sap/opu/odata/sap/ZGW_REGISTRA_SRV/OUTDELIVSet',
    )
  })
})
