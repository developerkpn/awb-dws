// Regression checks for the PR #11 review findings. Each test PASSES when the bug is fixed.
import bcrypt from 'bcrypt'
import request from 'supertest'
import type TestAgent from 'supertest/lib/agent'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import app from '../src/app'
import { loadControllers, parseGateConfig } from '../src/config/controllers'
import { env } from '../src/config/env'
import { prisma } from '../src/config/prisma'
import { BarrierAutoClose } from '../src/devices/controller/barrier-auto-close'
import { GateStation } from '../src/devices/controller/gate.station'
import { currentMillReportDate, millReportRangeUtc } from '../src/lib/mobile-response'
import { signedPhotoUrl } from '../src/lib/photo-url'
import driverBlacklistService from '../src/modules/driver-blacklist/driver-blacklist.service'
import { gateHandlers } from '../src/modules/gate/gate.service'
import type { ControllerBoard } from '../src/types/controller'
import { DRIVER_PHOTO, ORIGIN, seedSapMasters } from './helpers'

async function cleanDatabase(): Promise<void> {
  await prisma.labBeritaAcara.deleteMany()
  await prisma.labHoldDecision.deleteMany()
  await prisma.stagePhoto.deleteMany()
  await prisma.stageSubmission.deleteMany()
  await prisma.tapRecord.deleteMany()
  await prisma.managerCheck.deleteMany()
  await prisma.cctvLog.deleteMany()
  await prisma.readoptRequest.deleteMany()
  await prisma.cancelRequest.deleteMany()
  await prisma.driverInfraction.deleteMany()
  await prisma.weighingCorrection.deleteMany()
  await prisma.weighingTicketPrint.deleteMany()
  await prisma.weighing.deleteMany()
  await prisma.registrationQuality.deleteMany()
  await prisma.registrationDeduction.deleteMany()
  await prisma.registrationDo.deleteMany()
  await prisma.registrationDestination.deleteMany()
  await prisma.registrationContainer.deleteMany()
  await prisma.registrationPhoto.deleteMany()
  await prisma.registration.deleteMany()
  await prisma.rfidCard.deleteMany()
  await prisma.controllerEvent.deleteMany()
  await prisma.controller.deleteMany()
  await prisma.bypassCardTap.deleteMany()
  await prisma.fcmToken.deleteMany()
  await prisma.authSession.deleteMany()
  await prisma.userRole.deleteMany()
  await prisma.role.deleteMany()
  await prisma.user.deleteMany()
}

async function seedUsers() {
  const passwordHash = await bcrypt.hash('password123', 4)

  const users: Array<[string, string[]]> = [
    ['admin', ['admin']],
    ['manager', ['manager']],
    ['ho_view', ['ho_manager']],
    ['sampler', ['sampling_operator']],
    ['gate_op', ['registration_operator']],
  ]

  for (const [username, roleCodes] of users) {
    const user = await prisma.user.create({
      data: {
        username,
        name: username,
        role: roleCodes.includes('admin') ? 'ADMIN' : username === 'gate_op' ? 'OPERATOR' : 'TCS',
        passwordHash,
      },
    })

    for (const code of roleCodes) {
      const role = await prisma.role.upsert({
        where: { code },
        create: {
          code,
          label: code,
        },
        update: {},
      })

      await prisma.userRole.create({
        data: {
          userId: user.id,
          roleId: role.id,
        },
      })
    }
  }
}

async function mobileToken(username: string): Promise<string> {
  const res = await request(app).post('/api/mobile/login').send({
    username,
    password: 'password123',
  })

  expect(res.status).toBe(200)

  return res.body.data.token as string
}

async function consoleAgent(username: string): Promise<TestAgent> {
  const agent = request.agent(app)

  const res = await agent.post('/api/auth/login').set('Origin', ORIGIN).send({
    username,
    password: 'password123',
  })

  expect(res.status).toBe(200)

  return agent
}

let cards = 0

async function register(agent: TestAgent, overrides: Record<string, unknown> = {}) {
  const res = await agent
    .post('/api/registrations')
    .set('Origin', ORIGIN)
    .send({
      cardNumber: `88${String(++cards).padStart(8, '0')}`,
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
        },
      ],
      qualities: [
        {
          code: 'FFA',
          estateValue: '4.25',
        },
      ],
      ...overrides,
    })

  expect(res.status, JSON.stringify(res.body)).toBe(201)

  return res.body.data as { id: string; number: string; cardNumber?: string }
}

const weighHeader = {
  reportDate: '2026-12-10',
  ticketRemark: 'CPO MASUK',
  weighbridge: 'WB1',
}

async function weighIn(agent: TestAgent, id: string) {
  const res = await agent
    .post(`/api/weighbridge/${id}/first`)
    .set('Origin', ORIGIN)
    .send({
      ...weighHeader,
      weightKg: '35000',
    })

  expect(res.status, JSON.stringify(res.body)).toBe(200)
}

const setStage = (id: string, stageCode: string) =>
  prisma.registration.update({
    where: { id },
    data: {
      stageCode,
      status: 'ACTIVE',
    },
  })

const cardOf = async (id: string) =>
  (
    await prisma.registration.findUniqueOrThrow({
      where: { id },
    })
  ).cardNumber!

async function setBelStage(stageCode: string, data: { requiresTapIn: boolean; config: string }) {
  await prisma.flowStage.update({
    where: {
      flowCode_stageCode: {
        flowCode: 'BEL',
        stageCode,
      },
    },
    data: {
      ...data,
      canReject: true,
    },
  })
}

const sends = (actions: ReturnType<BarrierAutoClose['tick']>) =>
  actions.flatMap((a) => ('send' in a ? [a.send] : []))

const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 50 && !(await check()); i++) await new Promise((r) => setTimeout(r, 100))
}

const wbRows = (host: string, usage: string) => [
  {
    controllerIp: host,
    controllerPort: 50001,
    usage,
    wbSide: 'side_a',
    isWbController: true,
  },
  {
    controllerIp: host,
    controllerPort: 50001,
    usage,
    wbSide: 'side_b',
    isWbController: true,
  },
]

async function stationAtHost(host: string) {
  const board = (await loadControllers()).filter((c) => c.host === host) as ControllerBoard
  const station = new GateStation(board, gateHandlers)
  const sent: string[] = []

  vi.spyOn(station.connection, 'sendCommand').mockImplementation((cmd: string) => {
    sent.push(cmd)

    return true
  })

  return {
    station,
    sent,
  }
}

describe('PR #11 review fixes', () => {
  let op: TestAgent

  beforeAll(async () => {
    await cleanDatabase()
    await seedSapMasters()
    await seedUsers()

    await setBelStage('sampling', {
      requiresTapIn: false,
      config: '{}',
    })

    await setBelStage('lab', {
      requiresTapIn: false,
      config: '{}',
    })

    op = await consoleAgent('gate_op')
  })

  afterEach(async () => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    await prisma.tapRecord.deleteMany()
    await prisma.controllerEvent.deleteMany()
    await prisma.controller.deleteMany()
  })

  afterAll(async () => {
    await cleanDatabase()
    await prisma.$disconnect()
  })

  it('FIX 1: the Android app reads last-submission with only its Bearer token', async () => {
    const token = await mobileToken('sampler')
    const { id } = await register(op)

    const res = await request(app)
      .get(`/api/registrations/${id}/stages/sampling/last-submission`)
      .set('Authorization', `Bearer ${token}`)

    expect(res.status).toBe(200)
  })

  it('FIX 2: TCS-only accounts cannot use the console, and the two token kinds do not cross', async () => {
    const consoleLogin = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({
      username: 'ho_view',
      password: 'password123',
    })

    const { id } = await register(op)

    await weighIn(op, id)

    const hoToken = await mobileToken('ho_view')

    const cancel = await request(app)
      .post(`/api/weighbridge/${id}/cancel`)
      .set('Origin', ORIGIN)
      .set('Cookie', `awb_site_session=${hoToken}`)
      .send({ reason: 'cancelled with a mobile token' })

    const reg = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    const consoleRes = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({
      username: 'gate_op',
      password: 'password123',
    })

    const consoleToken = /awb_site_session=([^;]+)/.exec(
      String(consoleRes.headers['set-cookie']),
    )?.[1]

    const asBearer = await request(app)
      .get(`/api/registrations/${id}/stages/sampling/last-submission`)
      .set('Authorization', `Bearer ${consoleToken}`)

    expect(consoleLogin.status).toBe(401)
    expect(cancel.status).toBe(401)
    expect(reg.status).toBe('ACTIVE')
    expect(consoleToken).toBeTruthy()
    expect(asBearer.status).toBe(401)
  })

  it('FIX 3: two sampling approvals close together give one submission and never skip lab', async () => {
    const token = await mobileToken('sampler')
    const outcomes: string[] = []
    const bad: string[] = []

    for (const delay of [0, 0, 0, 10, 20, 20, 30, 30, 40, 40, 50, 60, 80, 100]) {
      const { id } = await register(op)

      await setStage(id, 'sampling')

      const submit = () =>
        request(app)
          .post('/api/stages/submit')
          .set('Authorization', `Bearer ${token}`)
          .send({
            registration_id: id,
            status: 'approved',
            data: {},
          })
          .then((r) => r)

      const first = submit()

      await new Promise((resolve) => setTimeout(resolve, delay))

      const [a, b] = await Promise.all([first, submit()])

      const reg = await prisma.registration.findUniqueOrThrow({
        where: { id },
      })

      const subs = await prisma.stageSubmission.count({
        where: { registrationId: id },
      })

      const line = `+${delay}ms: ${a.status}+${b.status} → ${reg.stageCode}, ${subs} submission(s)`

      outcomes.push(line)

      if (reg.stageCode !== 'lab' || subs !== 1 || a.status >= 500 || b.status >= 500)
        bad.push(line)
    }

    expect(bad).toEqual([])
  }, 240_000)

  it('FIX 4: two concurrent manager approvals of one check apply once', async () => {
    const token = await mobileToken('manager')
    const outcomes: string[] = []

    for (let i = 0; i < 8; i++) {
      const { id } = await register(op)
      const reg = await setStage(id, 'sampling')

      const check = await prisma.managerCheck.create({
        data: {
          registrationId: id,
          flowCode: reg.flowCode,
          stageCode: 'sampling',
        },
      })

      const decide = () =>
        request(app)
          .post(`/api/manager/checks/${check.id}/decision`)
          .set('Authorization', `Bearer ${token}`)
          .send({ decision: 'approve' })

      const [a, b] = await Promise.all([decide(), decide()])

      const after = await prisma.registration.findUniqueOrThrow({
        where: { id },
      })

      outcomes.push(`${[a.status, b.status].sort().join('+')} → ${after.stageCode}`)
    }

    expect(outcomes.every((o) => /^200\+(409|422) → lab$/.test(o))).toBe(true)
  }, 120_000)

  it('FIX 5: a manager reject after the first weight sends the truck to WB OUT; a cancel closes its weighing', async () => {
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

    const managerToken = await mobileToken('manager')
    const { id } = await register(op)
    const card = await cardOf(id)

    await weighIn(op, id)

    const reg = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    const check = await prisma.managerCheck.create({
      data: {
        registrationId: id,
        flowCode: reg.flowCode,
        stageCode: reg.stageCode,
      },
    })

    const reject = await request(app)
      .post(`/api/manager/checks/${check.id}/decision`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ decision: 'reject' })

    const after = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    const tapOut = await request(app).post('/api/gate/tap').send({ card_no: card })

    const second = await op
      .post(`/api/weighbridge/${id}/second`)
      .set('Origin', ORIGIN)
      .send({
        ...weighHeader,
        weightKg: '35020',
      })

    const weighing = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: id },
    })

    // Cancel request approved after the first weight: the open weighing is cancelled with the truck.
    const other = await register(op)

    await weighIn(op, other.id)

    const otherReg = await prisma.registration.findUniqueOrThrow({
      where: { id: other.id },
    })

    const cancelRequest = await prisma.cancelRequest.create({
      data: {
        registrationId: other.id,
        fromStatus: otherReg.status,
        fromStageCode: otherReg.stageCode,
        reason: 'Driver asked to cancel',
      },
    })

    const approve = await request(app)
      .post(`/api/manager/cancel-requests/${cancelRequest.id}/decision`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ decision: 'approve' })

    const otherAfter = await prisma.registration.findUniqueOrThrow({
      where: { id: other.id },
    })

    const otherWeighing = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: other.id },
    })

    expect(reject.status).toBe(200)
    expect(after.status).toBe('ACTIVE')
    expect(after.stageCode).toBe('wb_out')
    expect(tapOut.status).toBe(200)
    expect(second.status).toBe(200)
    expect(weighing.status).toBe('COMPLETED')
    expect(approve.status).toBe(200)
    expect(otherAfter.status).toBe('CANCELLED')
    expect(otherWeighing.status).toBe('CANCELLED')
  }, 60_000)

  it('DECISION: a rejected truck still weighs out at WB OUT, even at exactly its first weight', async () => {
    const sampler = await mobileToken('sampler')
    const { id } = await register(op)

    await weighIn(op, id)

    const reject = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${sampler}`)
      .send({
        registration_id: id,
        status: 'rejected',
        data: {},
      })

    const routed = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    const second = await op
      .post(`/api/weighbridge/${id}/second`)
      .set('Origin', ORIGIN)
      .send({
        ...weighHeader,
        weightKg: '35000',
      })

    const weighing = await prisma.weighing.findUniqueOrThrow({
      where: { registrationId: id },
    })

    expect(reject.status).toBe(200)
    expect(routed.stageCode).toBe('wb_out')
    expect(second.status).toBe(200)
    expect(weighing.status).toBe('COMPLETED')
  })

  it('DECISION: a truck rejected at WB IN before its first weight ends there, as in VCF, and frees its card', async () => {
    const managerToken = await mobileToken('manager')
    const { id } = await register(op)
    const card = await cardOf(id)

    const reject = await request(app)
      .post(`/api/manager/registrations/${id}/cctv-override`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        decision: 'reject',
        notes: 'Plate does not match',
      })

    const after = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    const weighings = await prisma.weighing.count({
      where: { registrationId: id },
    })

    // No console action can end a REJECTED registration, so only the reject itself can release the card.
    const exit = await op.post(`/api/registrations/${id}/exit`).set('Origin', ORIGIN)

    const cancel = await op.post(`/api/weighbridge/${id}/cancel`).set('Origin', ORIGIN).send({
      reason: 'Truck turned away at WB IN',
    })

    const again = await op
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send({
        cardNumber: card,
        driverPhoto: DRIVER_PHOTO,
        weighingType: '2X',
        plateNumber: 'KB 1234 XY',
        transporterCode: 'BMS',
        licenseNumber: '000815290110',
        driverName: 'AGIL HASAN',
        destinations: [{ code: 'REF' }],
        hasOtherPartyWeight: false,
        dos: [
          {
            transactionCode: 'BEL',
            doNumber: 'SK01II02-00139',
          },
        ],
        qualities: [
          {
            code: 'FFA',
            estateValue: '4.25',
          },
        ],
      })

    expect(reject.status).toBe(200)
    expect(after.status).toBe('REJECTED')
    expect(after.stageCode).toBe('wb_in')
    expect(weighings).toBe(0)
    expect(exit.status).toBe(409)
    expect(cancel.status).toBe(409)
    expect(again.status).toBe(201)

    const wbIn = await op.get('/api/registrations?phase=WB_IN')
    const rejectedTab = await op.get('/api/registrations?phase=REJECTED')
    const ids = (res: typeof wbIn) => res.body.data.items.map((row: { id: string }) => row.id)

    expect(ids(wbIn)).not.toContain(id)
    expect(wbIn.body.data.counts.WB_IN).toBe(wbIn.body.data.total)
    expect(ids(rejectedTab)).toContain(id)
    expect(rejectedTab.body.data.counts.REJECTED).toBe(rejectedTab.body.data.total)
  })

  it('FIX 6: a truck with two DOs is refused at the first weight', async () => {
    const { id } = await register(op, {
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

    const first = await op
      .post(`/api/weighbridge/${id}/first`)
      .set('Origin', ORIGIN)
      .send({
        ...weighHeader,
        weightKg: '35000',
      })

    const weighings = await prisma.weighing.count({
      where: { registrationId: id },
    })

    expect(first.status).toBe(422)
    expect(weighings).toBe(0)
  })

  it('FIX 7: SVG photos are refused; stored photos are served as raster with nosniff', async () => {
    const token = await mobileToken('sampler')
    const { id } = await register(op)

    await setStage(id, 'sampling')

    const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(document.cookie)"/>'
    const svgPhoto = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

    const refused = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        registration_id: id,
        status: 'approved',
        data: {},
        photos: [svgPhoto],
      })

    const refusedPhotos = await prisma.stagePhoto.count({
      where: { registrationId: id },
    })

    const accepted = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        registration_id: id,
        status: 'approved',
        data: {},
        photos: [DRIVER_PHOTO],
      })

    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200)

    const stored = await prisma.stagePhoto.findFirstOrThrow({
      where: { registrationId: id },
    })

    const base = 'http://plant.local'
    const path = signedPhotoUrl(base, stored.id).slice(base.length)
    const jpeg = await request(app).get(path)

    // A row stored before the fix (SVG data URL) is no longer served.
    await prisma.stagePhoto.update({
      where: { id: stored.id },
      data: { photoData: svgPhoto },
    })

    const legacy = await request(app).get(path)

    expect(refused.status).toBe(422)
    expect(refusedPhotos).toBe(0)
    expect(jpeg.status).toBe(200)
    expect(jpeg.headers['content-type']).toContain('image/jpeg')
    expect(jpeg.headers['x-content-type-options']).toBe('nosniff')
    expect(legacy.status).toBe(415)
    expect(String(legacy.headers['content-type'])).not.toContain('svg')
  })

  it('FIX 8: only the reader of the truck’s own station records its tap', async () => {
    await setBelStage('sampling', {
      requiresTapIn: true,
      config: '{}',
    })

    try {
      const reader = await prisma.controller.create({
        data: {
          controllerIp: '127.0.0.1',
          usage: 'UNLOADING',
          isWbController: false,
        },
      })

      const token = await mobileToken('sampler')
      const { id } = await register(op)
      const card = await cardOf(id)

      await setStage(id, 'sampling')

      const wrongTap = await request(app).post('/api/gate/tap').send({ card_no: card })

      const tapsAfterWrong = await prisma.tapRecord.count({
        where: { registrationId: id },
      })

      const submitAfterWrong = await request(app)
        .post('/api/stages/submit')
        .set('Authorization', `Bearer ${token}`)
        .send({
          registration_id: id,
          status: 'approved',
          data: {},
        })

      await prisma.controller.update({
        where: { id: reader.id },
        data: { usage: 'SAMPLING' },
      })

      const rightTap = await request(app).post('/api/gate/tap').send({ card_no: card })

      const submitAfterRight = await request(app)
        .post('/api/stages/submit')
        .set('Authorization', `Bearer ${token}`)
        .send({
          registration_id: id,
          status: 'approved',
          data: {},
        })

      expect(wrongTap.body.outcome).toBe('rejected')
      expect(tapsAfterWrong).toBe(0)
      expect(submitAfterWrong.status).toBe(403)
      expect(rightTap.body.outcome).toBe('recorded')
      expect(submitAfterRight.status).toBe(200)
    } finally {
      await setBelStage('sampling', {
        requiresTapIn: false,
        config: '{}',
      })
    }
  })

  it('FIX 9: on a board shared by both WB sides, a WB OUT tap opens side B', async () => {
    await prisma.controller.createMany({
      data: [
        {
          controllerIp: '10.99.0.1',
          controllerPort: 50001,
          usage: 'WB1',
          wbSide: 'side_a',
          isWbController: true,
          gateConfig: '{"open_cmd":"OPEN1"}',
        },
        {
          controllerIp: '10.99.0.1',
          controllerPort: 50001,
          usage: 'WB1',
          wbSide: 'side_b',
          isWbController: true,
          gateConfig: '{"open_cmd":"OPEN5"}',
        },
      ],
    })

    const { id } = await register(op)

    await setStage(id, 'wb_out')

    const { station, sent } = await stationAtHost('10.99.0.1')
    const result = await station.handleTap(await cardOf(id), 'controller')

    station.stop()

    expect(result.controller.wbSide).toBe('side_b')
    expect(sent).toContain('OPEN5')
    expect(sent).not.toContain('OPEN1')
  })

  it('PLANT SETUP: one controller per side with the same commands; each side opens and auto-closes', async () => {
    await prisma.controller.createMany({
      data: [
        {
          controllerIp: '10.99.0.11',
          controllerPort: 50001,
          usage: 'WB1',
          wbSide: 'side_a',
          isWbController: true,
          sensorCount: 3,
        },
        {
          controllerIp: '10.99.0.13',
          controllerPort: 50001,
          usage: 'WB1',
          wbSide: 'side_b',
          isWbController: true,
          sensorCount: 3,
        },
      ],
    })

    const { id } = await register(op)
    const card = await cardOf(id)
    const sideA = await stationAtHost('10.99.0.11')
    const sideB = await stationAtHost('10.99.0.13')

    const tapIn = await sideA.station.handleTap(card, 'controller')

    await setStage(id, 'wb_out')

    const wrongSide = await sideA.station.handleTap(card, 'controller')
    const sentByAAfterWrongSide = [...sideA.sent]
    const tapOut = await sideB.station.handleTap(card, 'controller')

    sideA.station.stop()
    sideB.station.stop()

    // Own IPs: events of earlier tests are written without waiting and may land after their cleanup.
    const noAutoClose = await prisma.controllerEvent.count({
      where: {
        controllerIp: {
          in: ['10.99.0.11', '10.99.0.13'],
        },
        eventType: {
          in: ['barrier_no_autoclose', 'config_conflict'],
        },
      },
    })

    expect(tapIn.outcome).toBe('opened')
    expect(sentByAAfterWrongSide.filter((c) => c === 'OPEN1')).toHaveLength(1)
    expect(wrongSide.outcome).toBe('rejected')
    expect(tapOut.outcome).toBe('opened')
    expect(sideB.sent[0]).toBe('OPEN1')
    // OUT3ON: the side's own auto-close switched its traffic lamp on; OUT4ON is the buzzer for the wrong-side tap.
    expect(sideA.sent).toEqual(['OPEN1', 'OUT3ON', 'OUT4ON'])
    expect(sideB.sent).toEqual(['OPEN1', 'OUT3ON'])
    expect(noAutoClose).toBe(0)
  })

  it('FIX 10: in toggle mode an extra open does not invert the lamp', () => {
    const barrier = new BarrierAutoClose(parseGateConfig('{"traffic_mode":"toggle"}'))
    const sent: string[] = []

    sent.push(...sends(barrier.noteOpened(0)))
    sent.push(...sends(barrier.noteOpened(1_000)))

    barrier.onInputs(
      {
        1: true,
        2: false,
        3: false,
      },
      2_000,
    )

    barrier.onInputs(
      {
        1: false,
        2: false,
        3: false,
      },
      10_000,
    )

    sent.push(...sends(barrier.tick(12_000)))
    barrier.tick(17_000)

    const toggles = sent.filter((c) => c === 'OPEN3').length

    expect(barrier.state).toBe('CLOSED_IDLE')
    expect(toggles).toBe(2)
  })

  it('FIX 11: blacklisting and unblacklisting cover every spelling of one SIM', async () => {
    const managerToken = await mobileToken('manager')

    const [dashed, plain] = await Promise.all(
      ['0008-1529-0110', '000815290110'].map((licenseNumber) =>
        prisma.driverInfraction.create({
          data: {
            licenseNumber,
            driverName: 'AGIL HASAN',
            plateNumber: 'B 9005 SDC',
            gateType: 'IN',
            status: 'flagged',
          },
        }),
      ),
    )

    try {
      const block = await request(app)
        .post(`/api/manager/driver-blacklist/${plain!.id}/blacklist`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ remarks: 'test' })

      const dashedBlocked = await prisma.driverInfraction.findUniqueOrThrow({
        where: { id: dashed!.id },
      })

      const unblock = await request(app)
        .post(`/api/manager/driver-blacklist/${dashed!.id}/unblacklist`)
        .set('Authorization', `Bearer ${managerToken}`)

      const plainAfter = await prisma.driverInfraction.findUniqueOrThrow({
        where: { id: plain!.id },
      })

      const match = await driverBlacklistService.findActiveBlacklistByLicense('0008 1529 0110')

      expect(block.status).toBe(200)
      expect(dashedBlocked.status).toBe('blacklisted')
      expect(unblock.status).toBe(200)
      expect(plainAfter.status).toBe('flagged')
      expect(match).toBeNull()
    } finally {
      await prisma.driverInfraction.deleteMany()
    }
  })

  it('FIX 12: WB station status shows a truck only on the bridge it tapped in at', async () => {
    const adminToken = await mobileToken('admin')
    const previous = env.SITE_WEIGHBRIDGES

    env.SITE_WEIGHBRIDGES = 'WB1,WB2'

    try {
      await prisma.controller.createMany({
        data: [...wbRows('10.99.0.1', 'WB1'), ...wbRows('10.99.0.2', 'WB2')],
      })

      const ids: string[] = []

      for (const plateNumber of ['B 9005 SDC', 'KB 1234 XY', 'DA 5555 ZZ']) {
        const { id } = await register(op, { plateNumber })

        await setStage(id, 'wb_in')
        ids.push(id)
      }

      const status = async () => {
        const res = await request(app)
          .get('/api/admin/wb-stations/status')
          .set('Authorization', `Bearer ${adminToken}`)

        return (
          res.body.data as Array<{ usage: string; busy: boolean; plate_number: string | null }>
        ).map((r) => `${r.usage}: ${r.busy ? r.plate_number : 'free'}`)
      }

      const queued = await status()
      const wb1 = await stationAtHost('10.99.0.1')

      await wb1.station.handleTap(await cardOf(ids[1]!), 'controller')
      wb1.station.stop()

      const afterWb1Tap = await status()
      const wb2 = await stationAtHost('10.99.0.2')

      await wb2.station.handleTap(await cardOf(ids[1]!), 'controller')
      wb2.station.stop()

      const afterWb2Tap = await status()

      expect(queued).toEqual(['WB1: free', 'WB2: free'])
      expect(afterWb1Tap).toEqual(['WB1: KB 1234 XY', 'WB2: free'])
      expect(afterWb2Tap).toEqual(['WB1: free', 'WB2: KB 1234 XY'])
    } finally {
      env.SITE_WEIGHBRIDGES = previous
    }
  })

  it('FIX 13: on a UTC server, weighbridge and mill report agree on the WIB report day', async () => {
    const { id } = await register(op)
    const previousTz = process.env.TZ

    process.env.TZ = 'UTC'

    vi.useFakeTimers({
      toFake: ['Date'],
    })

    try {
      for (const [label, utc, expected] of [
        ['10:00 WIB 10 Dec', '2026-12-10T03:00:00.000Z', '2026-12-10'],
        ['06:30 WIB 10 Dec', '2026-12-09T23:30:00.000Z', '2026-12-09'],
      ] as const) {
        vi.setSystemTime(new Date(utc))

        const form = await op.get(`/api/weighbridge/${id}`).set('Origin', ORIGIN)
        const mill = millReportRangeUtc(expected)
        const now = new Date()

        expect(form.status).toBe(200)
        expect(form.body.data.defaultReportDate, label).toBe(expected)
        expect(currentMillReportDate(), label).toBe(expected)
        expect(now >= mill.start && now <= mill.end, label).toBe(true)
      }
    } finally {
      vi.useRealTimers()
      process.env.TZ = previousTz
    }
  })

  it('MINOR A: controller health counts dropped connections and failed connects', async () => {
    const adminToken = await mobileToken('admin')

    await prisma.controller.createMany({
      data: wbRows('10.99.0.2', 'WB1'),
    })

    const { station } = await stationAtHost('10.99.0.2')

    vi.spyOn(station.connection, 'start').mockImplementation(() => {})
    station.start()

    for (const status of [
      'connecting',
      'connected',
      'disconnected',
      'connecting',
      'disconnected',
      'connecting',
      'disconnected',
    ] as const)
      station.connection.emit('status', status)

    station.stop()

    await until(
      async () =>
        (await prisma.controllerEvent.count({
          where: { controllerIp: '10.99.0.2' },
        })) >= 7,
    )

    const res = await request(app)
      .get('/api/admin/controllers/health')
      .set('Authorization', `Bearer ${adminToken}`)

    const row = (res.body.data as Array<Record<string, unknown>>).find(
      (c) => c.controller_ip === '10.99.0.2',
    )

    expect(row?.disconnects_today).toBe(1)
    expect(row?.connect_failures_today).toBe(2)
  })

  it('MINOR B: ho_manager can view a CCTV photo like a manager', async () => {
    const send = async (username: string) =>
      request(app)
        .post('/api/manager/cctv-photo')
        .set('Authorization', `Bearer ${await mobileToken(username)}`)
        .send({ path: 'hasil_deteksi/none.jpg' })

    const ho = await send('ho_view')
    const manager = await send('manager')

    expect(ho.status).toBe(manager.status)
  })

  it('FOLLOW-UP: the app cannot submit a console-only stage', async () => {
    const token = await mobileToken('sampler')
    const { id } = await register(op)

    const res = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        registration_id: id,
        status: 'approved',
        data: {},
      })

    const reg = await prisma.registration.findUniqueOrThrow({
      where: { id },
    })

    expect(res.status).toBe(422)
    expect(reg.stageCode).toBe('wb_in')
  })
})
