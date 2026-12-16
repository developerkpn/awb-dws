import bcrypt from 'bcrypt'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import app from '../src/app'
import { env } from '../src/config/env'
import { prisma } from '../src/config/prisma'
import masterService from '../src/modules/master/master.service'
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
  await prisma.registrationDo.deleteMany()
  await prisma.registrationPhoto.deleteMany()
  await prisma.registration.deleteMany()
  await prisma.hole.deleteMany()
  await prisma.tank.deleteMany()
  await prisma.rfidCard.deleteMany()
  await prisma.controllerEvent.deleteMany()
  await prisma.controller.deleteMany()
  await prisma.bypassCardTap.deleteMany()
  await prisma.fcmToken.deleteMany()
  await prisma.authSession.deleteMany()
  await prisma.userRole.deleteMany()
  await prisma.role.deleteMany()
  await prisma.user.deleteMany()
  await prisma.driver.deleteMany()
  await prisma.vehicle.deleteMany()
  await prisma.contractQuality.deleteMany()
  await prisma.contract.deleteMany()
  await prisma.commodityQuality.deleteMany()
  await prisma.commodity.deleteMany()
}

async function seedUsersAndRoles() {
  const passwordHash = await bcrypt.hash('password123', 4)

  const roles = await Promise.all([
    prisma.role.create({
      data: {
        code: 'admin',
        label: 'Administrator',
      },
    }),
    prisma.role.create({
      data: {
        code: 'manager',
        label: 'Manager',
      },
    }),
    prisma.role.create({
      data: {
        code: 'ho_manager',
        label: 'HO Monitor',
      },
    }),
    prisma.role.create({
      data: {
        code: 'sampling_operator',
        label: 'Sampling Operator',
      },
    }),
    prisma.role.create({
      data: {
        code: 'lab_operator',
        label: 'Lab Operator',
      },
    }),
    prisma.role.create({
      data: {
        code: 'loading_operator',
        label: 'Loading Operator',
      },
    }),
    prisma.role.create({
      data: {
        code: 'shift_lab_leader',
        label: 'Shift Lab Leader',
      },
    }),
    prisma.role.create({
      data: {
        code: 'registration_operator',
        label: 'Registration Operator',
      },
    }),
  ])

  const roleByCode = new Map(roles.map((r) => [r.code, r]))

  async function createUser(username: string, roleCodes: string[], isActive = true) {
    const user = await prisma.user.create({
      data: {
        username,
        name: username,
        role: roleCodes.includes('admin')
          ? 'ADMIN'
          : roleCodes.includes('registration_operator')
            ? 'OPERATOR'
            : 'TCS',
        passwordHash,
        isActive,
      },
    })

    for (const code of roleCodes) {
      await prisma.userRole.create({
        data: {
          userId: user.id,
          roleId: roleByCode.get(code)!.id,
        },
      })
    }

    return user
  }

  await createUser('admin', ['admin'])
  await createUser('manager', ['manager'])
  await createUser('ho_view', ['ho_manager'])
  await createUser('sampler', ['sampling_operator'])
  await createUser('analyst', ['lab_operator'])
  await createUser('loader', ['loading_operator'])
  await createUser('lab_leader', ['shift_lab_leader'])
  await createUser('gate_op', ['registration_operator'])
  await createUser('inactive_op', ['sampling_operator'], false)
}

async function loginAs(username: string): Promise<string> {
  const res = await request(app).post('/api/mobile/login').send({
    username,
    password: 'password123',
  })

  expect(res.status).toBe(200)

  return res.body.data.token as string
}

async function seedFlowConfigsAndMasters() {
  await seedSapMasters()

  const at = new Date()

  await masterService.backfill(
    'driver',
    [
      {
        licenseNumber: '000815290110',
        name: 'AGIL HASAN',
      },
      {
        licenseNumber: 'SIM-998877',
        name: 'Budi Santoso',
      },
      {
        licenseNumber: 'SIM-111222',
        name: 'Budi Santoso',
      },
      {
        licenseNumber: 'SIM-777001',
        name: 'Supir CPO',
      },
      {
        licenseNumber: 'SIM-PAR-01',
        name: 'Supir JUL',
      },
      {
        licenseNumber: 'SIM-SKIP-01',
        name: 'Supir LSM',
      },
    ],
    at,
  )

  await masterService.backfill(
    'transactionType',
    [
      {
        code: 'BEL',
        name: 'PEMBELIAN',
      },
      {
        code: 'JUL',
        name: 'PENJUALAN',
      },
      {
        code: 'LSM',
        name: 'LANGSIR MASUK',
      },
    ],
    at,
  )

  await masterService.backfill(
    'commodity',
    [
      {
        code: '8010-10.11102',
        name: 'CRUDE PALM OIL FFA 3.5-5',
        qualities: [
          {
            code: 'M&I',
            isNetDeduction: true,
          },
          {
            code: 'FFA',
            isNetDeduction: false,
          },
        ],
      },
      {
        code: '8010-10.11105',
        name: 'PALM KERNEL',
      },
    ],
    at,
  )

  await masterService.backfill(
    'contract',
    [
      {
        doNumber: 'DO-BEL-001',
        contractNumber: 'CTR-001',
        transactionCode: 'BEL',
        commodityCode: '8010-10.11102',
        relationCode: 'AT11002698',
        transporterCode: 'BMS',
        estateCode: 'EUK',
        quantityKg: '250000',
      },
      {
        doNumber: 'DO-LSM-001',
        contractNumber: 'CTR-LSM-01',
        transactionCode: 'LSM',
        commodityCode: '8010-10.11105',
        relationCode: 'AT11002698',
        transporterCode: 'BMS',
        estateCode: 'EUK',
        quantityKg: '250000',
      },
    ],
    at,
  )

  const tank = await prisma.tank.create({
    data: {
      tankNo: 'TK-CPO-01',
      commodityCode: '8010-10.11102',
    },
  })

  await prisma.flowStage.update({
    where: {
      flowCode_stageCode: {
        flowCode: 'BEL',
        stageCode: 'sampling',
      },
    },
    data: {
      requiresTapIn: true,
      canReject: true,
      config: JSON.stringify({
        requires_photos: true,
        min_photos: 1,
        fields: [
          {
            name: 'sample_code',
            label: 'Kode Sampel',
            type: 'text',
            required: true,
          },
        ],
      }),
    },
  })

  await prisma.flowStage.update({
    where: {
      flowCode_stageCode: {
        flowCode: 'BEL',
        stageCode: 'lab',
      },
    },
    data: {
      requiresTapIn: false,
      canHold: true,
      canReject: true,
      config: JSON.stringify({
        fields: [
          {
            name: 'ffa',
            label: 'FFA (%)',
            type: 'decimal',
            required: true,
            spec_max: 5,
          },
          {
            name: 'moisture',
            label: 'Moisture (%)',
            type: 'decimal',
            required: true,
            spec_max: 0.25,
          },
        ],
        supplier_quality: [
          {
            code: 'FFA',
            label: 'FFA Kebun',
          },
          {
            code: 'M&I',
            label: 'Moisture Kebun',
          },
        ],
      }),
    },
  })

  await prisma.flowStage.update({
    where: {
      flowCode_stageCode: {
        flowCode: 'BEL',
        stageCode: 'unloading',
      },
    },
    data: {
      requiresTapIn: true,
      canHold: true,
      canReject: true,
      maxRetries: 2,
      config: JSON.stringify({
        two_step: true,
        fields: [
          {
            name: 'tank_id',
            label: 'Tank',
            type: 'text',
            required: true,
            source: 'tanks',
          },
        ],
      }),
    },
  })

  await prisma.flowStage.update({
    where: {
      flowCode_stageCode: {
        flowCode: 'JUL',
        stageCode: 'loading',
      },
    },
    data: {
      requiresTapIn: false,
      config: JSON.stringify({ two_step: false }),
    },
  })

  await prisma.flowStage.update({
    where: {
      flowCode_stageCode: {
        flowCode: 'JUL',
        stageCode: 'sampling',
      },
    },
    data: { requiresTapIn: false },
  })

  await prisma.flowStage.update({
    where: {
      flowCode_stageCode: {
        flowCode: 'JUL',
        stageCode: 'lab',
      },
    },
    data: {
      requiresTapIn: false,
      config: JSON.stringify({}),
    },
  })

  await prisma.flowStage.update({
    where: {
      flowCode_stageCode: {
        flowCode: 'LSM',
        stageCode: 'inspection',
      },
    },
    data: {
      requiresTapIn: false,
      config: JSON.stringify({
        skip_decision_field: 'run_qc',
        skip_stages_on_false: ['sampling', 'lab'],
        fields: [
          {
            name: 'run_qc',
            label: 'Jalankan QC?',
            type: 'boolean',
            required: false,
          },
        ],
      }),
    },
  })

  await prisma.flowStage.update({
    where: {
      flowCode_stageCode: {
        flowCode: 'LSM',
        stageCode: 'unloading',
      },
    },
    data: {
      requiresTapIn: false,
      canHold: true,
      maxRetries: 2,
    },
  })

  return { tank }
}

function registrationPayload(overrides: {
  licenseNumber: string
  plateNumber?: string
  cardNumber: string
  doNumber?: string
  transactionCode?: string
  qualities?: Array<{ code: string; estateValue: string }>
}) {
  return {
    cardNumber: overrides.cardNumber,
    driverPhoto: DRIVER_PHOTO,
    plateNumber: overrides.plateNumber ?? 'B 9005 SDC',
    licenseNumber: overrides.licenseNumber,
    transporterCode: 'BMS',
    destinationCode: 'REF',
    deliveryNote: 'SJ-001',
    hasOtherPartyWeight: true,
    otherPartyReference: 'EXT-01',
    otherPartyWeighedAt: '2026-12-09T07:00:00.000+07:00',
    otherPartyGross: '35400',
    otherPartyTare: '10000',
    dos: [
      {
        transactionCode: overrides.transactionCode ?? 'BEL',
        doNumber: overrides.doNumber ?? 'DO-BEL-001',
        factoryNet: '25000',
        loadingNoteNumber: overrides.transactionCode === 'JUL' ? 'LN-001' : '',
      },
    ],
    qualities: overrides.qualities ?? [
      {
        code: 'FFA',
        estateValue: '3.8',
      },
      {
        code: 'M&I',
        estateValue: '0.18',
      },
    ],
  }
}

async function registerAs(username: string, payload: ReturnType<typeof registrationPayload>) {
  const agent = request.agent(app)

  const login = await agent.post('/api/auth/login').set('Origin', ORIGIN).send({
    username,
    password: 'password123',
  })

  expect(login.status).toBe(200)

  return agent.post('/api/registrations').set('Origin', ORIGIN).send(payload)
}

describe('Site API TCS Migration & Blacklist', () => {
  beforeEach(async () => {
    await cleanDatabase()
    await seedUsersAndRoles()
  })

  afterAll(async () => {
    await cleanDatabase()
    await prisma.$disconnect()
  })

  it('authenticates mobile users via sys_auth_session and blocks writes for ho_manager', async () => {
    const badLogin = await request(app).post('/api/mobile/login').send({
      username: 'sampler',
      password: 'wrong',
    })

    expect(badLogin.status).toBe(401)
    expect(badLogin.body.success).toBe(false)

    const inactiveLogin = await request(app).post('/api/mobile/login').send({
      username: 'inactive_op',
      password: 'password123',
    })

    expect(inactiveLogin.status).toBe(403)

    const hoToken = await loginAs('ho_view')
    const meRes = await request(app).get('/api/mobile/me').set('Authorization', `Bearer ${hoToken}`)

    expect(meRes.status).toBe(200)
    expect(meRes.body.data.user.roles).toContain('ho_manager')

    const writeRes = await request(app)
      .post('/api/manager/fcm-token')
      .set('Authorization', `Bearer ${hoToken}`)
      .send({ device_token: 'abc-123' })

    expect(writeRes.status).toBe(403)
    expect(writeRes.body.success).toBe(false)

    // Read only, so ho_manager gets past the read-only guard (404: no such file in tests).
    const cctvPhoto = await request(app)
      .post('/api/manager/cctv-photo')
      .set('Authorization', `Bearer ${hoToken}`)
      .send({ path: 'hasil_deteksi/none.jpg' })

    expect(cctvPhoto.status).toBe(404)

    const mobileTokenAsCookie = await request(app)
      .get('/api/registrations')
      .set('Cookie', `awb_site_session=${hoToken}`)

    expect(mobileTokenAsCookie.status).toBe(401)

    const tcsConsoleLogin = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({
      username: 'ho_view',
      password: 'password123',
    })

    expect(tcsConsoleLogin.status).toBe(401)
  })

  it('requires an operator login on POST /api/registrations and blocks blacklisted SIMs from both infractions and mst_driver', async () => {
    await seedFlowConfigsAndMasters()
    const managerToken = await loginAs('manager')

    const unauthRes = await request(app)
      .post('/api/registrations')
      .set('Origin', ORIGIN)
      .send(
        registrationPayload({
          licenseNumber: 'SIM-998877',
          cardNumber: 'CARD-00',
        }),
      )

    expect(unauthRes.status).toBe(401)

    const infraction = await prisma.driverInfraction.create({
      data: {
        licenseNumber: 'SIM-998877',
        driverName: 'Budi Santoso',
        plateNumber: 'B 9005 SDC',
        gateType: 'IN',
        status: 'flagged',
      },
    })

    const blRes = await request(app)
      .post(`/api/manager/driver-blacklist/${infraction.id}/blacklist`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ remarks: 'Turun dari kabin saat penimbangan' })

    expect(blRes.status).toBe(200)

    const blockedReg = await registerAs(
      'gate_op',
      registrationPayload({
        licenseNumber: 'SIM-998877',
        cardNumber: 'CARD-01',
      }),
    )

    expect(blockedReg.status).toBe(422)
    expect(blockedReg.body.details.licenseNumber[0]).toContain('Turun dari kabin saat penimbangan')

    // Also block WB.NET master blacklisted drivers (mst_driver.is_blacklisted = true)
    await prisma.driver.updateMany({
      where: { licenseNumber: 'SIM-777001' },
      data: { isBlacklisted: true },
    })

    const masterBlockedReg = await registerAs(
      'gate_op',
      registrationPayload({
        licenseNumber: 'SIM-777001',
        cardNumber: 'CARD-02',
      }),
    )

    expect(masterBlockedReg.status).toBe(422)
    expect(masterBlockedReg.body.details).toHaveProperty('licenseNumber')

    // Same driver name with a different un-blacklisted SIM succeeds
    const sameNameDifferentSim = await registerAs(
      'gate_op',
      registrationPayload({
        licenseNumber: 'SIM-111222',
        cardNumber: 'CARD-03',
      }),
    )

    expect(sameNameDifferentSim.status).toBe(201)

    const unblRes = await request(app)
      .post(`/api/manager/driver-blacklist/${infraction.id}/unblacklist`)
      .set('Authorization', `Bearer ${managerToken}`)

    expect(unblRes.status).toBe(200)

    const unblockedReg = await registerAs(
      'gate_op',
      registrationPayload({
        licenseNumber: 'SIM-998877',
        cardNumber: 'CARD-04',
      }),
    )

    expect(unblockedReg.status).toBe(201)
  })

  it('runs DB-driven Purchasing flow with awb_weighing, Lab Hold BA PDF, two-step, and reports', async () => {
    const { tank } = await seedFlowConfigsAndMasters()
    const samplerToken = await loginAs('sampler')
    const analystToken = await loginAs('analyst')
    const loaderToken = await loginAs('loader')
    const labLeaderToken = await loginAs('lab_leader')
    const managerToken = await loginAs('manager')

    const regRes = await registerAs(
      'gate_op',
      registrationPayload({
        licenseNumber: 'SIM-777001',
        cardNumber: 'CARD-BEL-1',
      }),
    )

    expect(regRes.status).toBe(201)
    const regId = regRes.body.data.id as string
    const regNumber = regRes.body.data.number as string

    await prisma.weighing.create({
      data: {
        registrationId: regId,
        number: 'EUK1000001',
        reportDate: new Date(),
        status: 'COMPLETED',
        firstWeightKg: 35000,
        firstWeighedAt: new Date(),
        firstWeighedById: (
          await prisma.user.findUniqueOrThrow({
            where: { username: 'admin' },
          })
        ).id,
        secondWeightKg: 10000,
        secondWeighedAt: new Date(),
        netKg: 25000,
      },
    })

    // Even a TCS admin cannot move a truck past the weighbridge from the app.
    const wbFromApp = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${await loginAs('admin')}`)
      .send({
        registration_id: regId,
        stage_code: 'wb_in',
        status: 'approved',
      })

    expect(wbFromApp.status).toBe(422)

    expect(
      (
        await prisma.registration.findUniqueOrThrow({
          where: { id: regId },
        })
      ).stageCode,
    ).toBe('wb_in')

    // Advance past wb_in to sampling as WB completed
    await prisma.registration.update({
      where: { id: regId },
      data: {
        stageCode: 'sampling',
        status: 'ACTIVE',
      },
    })

    const dashRes = await request(app)
      .get('/api/dashboard/stations')
      .set('Authorization', `Bearer ${samplerToken}`)

    expect(dashRes.status).toBe(200)

    const cpoSamplingTile = dashRes.body.data.find(
      (x: { station: string; commodity_code: string }) =>
        x.station === 'sampling' && x.commodity_code === '8010-10.11102',
    )

    expect(cpoSamplingTile.statistics.waiting).toBe(1)
    expect(cpoSamplingTile.statistics.identity_ok).toBe(true)

    const supplierRes = await request(app)
      .get(`/api/stations/sampling/supplier-info?commodity=8010-10.11102&ticket=${regNumber}`)
      .set('Authorization', `Bearer ${samplerToken}`)

    expect(supplierRes.status).toBe(200)
    expect(supplierRes.body.data.do_no).toBe('SJ-001')
    expect(supplierRes.body.data.tonnage_kg).toBe(25400)
    expect(supplierRes.body.data.quality).toHaveLength(2)

    const manualTapRes = await request(app)
      .post(`/api/manager/registrations/${regId}/manual-tap`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ notes: 'Reader sampling rusak' })

    expect(manualTapRes.status).toBe(200)

    // Two Approves at the same moment (double tap or app retry): only one may move the truck.
    const submitTwice = () =>
      request(app)
        .post('/api/stages/submit')
        .set('Authorization', `Bearer ${samplerToken}`)
        .send({
          registration_id: regId,
          status: 'approved',
          data: { sample_code: 'SMP-01' },
          photos: ['data:image/jpeg;base64,aGVsbG8='],
        })

    const racing = await Promise.all([submitTwice(), submitTwice()])
    const submitSampling = racing.find((r) => r.status === 200)!

    expect(racing.map((r) => r.status).sort()).toEqual([200, 409])
    expect(submitSampling.status).toBe(200)

    // The manual tap and the one approval that moved the truck are on its journey.
    const journey = await prisma.journeyEvent.findMany({
      where: {
        registrationId: regId,
        event: {
          in: ['MANAGER_DECIDED', 'STAGE_SUBMITTED'],
        },
      },
      orderBy: { occurredAt: 'asc' },
    })

    expect(
      journey.map((event) => [event.event, event.source, event.fromStageCode, event.stageCode]),
    ).toEqual([
      ['MANAGER_DECIDED', 'MOBILE', null, 'sampling'],
      ['STAGE_SUBMITTED', 'MOBILE', 'sampling', 'lab'],
    ])

    const replayedSampling = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${samplerToken}`)
      .send({
        registration_id: regId,
        stage_code: 'sampling',
        status: 'approved',
        data: { sample_code: 'SMP-01' },
      })

    expect(replayedSampling.status).not.toBe(200)

    expect(
      (
        await prisma.registration.findUniqueOrThrow({
          where: { id: regId },
        })
      ).stageCode,
    ).toBe('lab')

    const lastSampling = await request(app)
      .get(`/api/registrations/${regId}/stages/sampling/last-submission`)
      .set('Authorization', `Bearer ${samplerToken}`)

    expect(lastSampling.status).toBe(200)
    expect(lastSampling.body.success).toBe(true)

    const svgPhoto = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({
        registration_id: regId,
        status: 'approved',
        photos: ['data:image/svg+xml;base64,PHN2Zy8+'],
      })

    expect(svgPhoto.status).toBe(422)

    const labHoldRes = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({
        registration_id: regId,
        status: 'hold',
        spec_status: 'out_spec',
        remarks: 'FFA tinggi',
        data: {
          ffa: 6.1,
          moisture: 0.2,
        },
      })

    expect(labHoldRes.status).toBe(200)
    expect(labHoldRes.body.ba_number).toContain('/QC/BA/8010-10.11102/')

    const holdsRes = await request(app)
      .get('/api/lab-leader/holds')
      .set('Authorization', `Bearer ${labLeaderToken}`)

    expect(holdsRes.status).toBe(200)
    expect(holdsRes.body.data).toHaveLength(1)
    expect(holdsRes.body.data[0].out_of_spec_count).toBe(1)

    const baPdfRes = await request(app)
      .get(`/api/lab-leader/holds/${regId}/ba-pdf`)
      .set('Authorization', `Bearer ${labLeaderToken}`)

    expect(baPdfRes.status).toBe(200)
    expect(baPdfRes.headers['content-type']).toContain('application/pdf')

    const leaderApproveRes = await request(app)
      .post(`/api/lab-leader/holds/${regId}/decision`)
      .set('Authorization', `Bearer ${labLeaderToken}`)
      .send({
        decision: 'approve',
        note: 'Disetujui leader shift',
      })

    expect(leaderApproveRes.status).toBe(200)

    const duplicateDecision = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({
        registration_id: regId,
        stage_code: 'lab',
        status: 'approved',
        data: {
          ffa: 4.5,
          moisture: 0.2,
        },
      })

    expect(duplicateDecision.status).toBe(422)

    const unloadingTap = await request(app)
      .post(`/api/manager/registrations/${regId}/manual-tap`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ notes: 'Tap unloading manual' })

    expect(unloadingTap.status).toBe(200)

    const finishWithoutStart = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${loaderToken}`)
      .send({
        registration_id: regId,
        status: 'approved',
        data: { tank_id: tank.id },
      })

    expect(finishWithoutStart.status).toBe(422)

    const startRes = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${loaderToken}`)
      .send({
        registration_id: regId,
        status: 'started',
        data: { tank_id: tank.id },
      })

    expect(startRes.status).toBe(200)

    const finishRes = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${loaderToken}`)
      .send({
        registration_id: regId,
        status: 'approved',
        data: { tank_id: tank.id },
      })

    expect(finishRes.status).toBe(200)

    const tankTonnageRes = await request(app)
      .get('/api/stations/loading/tank-tonnage?commodity=8010-10.11102')
      .set('Authorization', `Bearer ${loaderToken}`)

    expect(tankTonnageRes.status).toBe(200)
    expect(tankTonnageRes.body.data.tanks[0].tank).toBe('TK-CPO-01')
    expect(tankTonnageRes.body.data.tanks[0].unloading_kg).toBe(25000)

    const detailRes = await request(app)
      .get(`/api/manager/registrations/${regId}`)
      .set('Authorization', `Bearer ${managerToken}`)

    expect(detailRes.status).toBe(200)
    expect(detailRes.body.data.header.dashboard_status).toBe('wb_out')
    expect(detailRes.body.data.weight_bridge.net).toBe(25000)

    const reportRes = await request(app)
      .get('/api/manager/report')
      .set('Authorization', `Bearer ${managerToken}`)

    expect(reportRes.status).toBe(200)
    expect(reportRes.body.data.summary.total_tickets).toBe(1)

    const exportRes = await request(app)
      .get('/api/manager/report/export')
      .set('Authorization', `Bearer ${managerToken}`)

    expect(exportRes.status).toBe(200)

    expect(exportRes.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
  })

  it('supports parallel_group flows and optional QC skip from DB stage config', async () => {
    await seedFlowConfigsAndMasters()
    const loaderToken = await loginAs('loader')
    const samplerToken = await loginAs('sampler')
    const analystToken = await loginAs('analyst')

    const julRegRes = await registerAs(
      'gate_op',
      registrationPayload({
        licenseNumber: 'SIM-PAR-01',
        cardNumber: 'CARD-JUL-1',
        transactionCode: 'JUL',
        doNumber: 'DO-2',
        qualities: [],
      }),
    )

    expect(julRegRes.status).toBe(201)
    const julRegId = julRegRes.body.data.id as string

    await prisma.registration.update({
      where: { id: julRegId },
      data: {
        stageCode: 'loading',
        status: 'ACTIVE',
      },
    })

    const approveLoading = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${loaderToken}`)
      .send({
        registration_id: julRegId,
        stage_code: 'loading',
        status: 'approved',
      })

    expect(approveLoading.status).toBe(200)

    const stillInGroup = await prisma.registration.findUnique({
      where: { id: julRegId },
    })

    expect(stillInGroup?.stageCode).toBe('loading')

    const approveSampling = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${samplerToken}`)
      .send({
        registration_id: julRegId,
        stage_code: 'sampling',
        status: 'approved',
      })

    expect(approveSampling.status).toBe(200)

    const approveLab = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${analystToken}`)
      .send({
        registration_id: julRegId,
        stage_code: 'lab',
        status: 'approved',
      })

    expect(approveLab.status).toBe(200)

    const advancedToWbOut = await prisma.registration.findUnique({
      where: { id: julRegId },
    })

    expect(advancedToWbOut?.stageCode).toBe('wb_out')

    const lsmRegRes = await registerAs(
      'gate_op',
      registrationPayload({
        licenseNumber: 'SIM-SKIP-01',
        plateNumber: 'KB 1234 XY',
        cardNumber: 'CARD-LSM-1',
        transactionCode: 'LSM',
        doNumber: 'DO-LSM-001',
        qualities: [],
      }),
    )

    expect(lsmRegRes.status).toBe(201)
    const lsmRegId = lsmRegRes.body.data.id as string

    await prisma.registration.update({
      where: { id: lsmRegId },
      data: {
        stageCode: 'inspection',
        status: 'ACTIVE',
      },
    })

    const skipRes = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${samplerToken}`)
      .send({
        registration_id: lsmRegId,
        status: 'approved',
        data: { run_qc: false },
      })

    expect(skipRes.status).toBe(200)

    const landedOnUnloading = await prisma.registration.findUnique({
      where: { id: lsmRegId },
    })

    expect(landedOnUnloading?.stageCode).toBe('unloading')
  })

  it('serves admin diagnostics and mobile update metadata', async () => {
    const adminToken = await loginAs('admin')

    await prisma.controller.create({
      data: {
        controllerIp: '192.168.10.21',
        controllerPort: 5000,
        usage: 'WB1',
        wbSide: 'side_a',
        isWbController: true,
        isActive: true,
      },
    })

    const [ctrlHealth, cctvHealth, wbStatus, wbOverview, mobileUpdate] = await Promise.all([
      request(app)
        .get('/api/admin/controllers/health')
        .set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/admin/cctv/health').set('Authorization', `Bearer ${adminToken}`),
      request(app)
        .get('/api/admin/wb-stations/status')
        .set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/admin/wb-overview').set('Authorization', `Bearer ${adminToken}`),
      request(app)
        .get(`/api/mobile-update/android?currentVersionCode=1&t=${randomUUID().slice(0, 4)}`)
        .set('Authorization', `Bearer ${adminToken}`),
    ])

    expect(ctrlHealth.status).toBe(200)
    expect(ctrlHealth.body.data).toHaveLength(1)
    expect(cctvHealth.status).toBe(200)
    expect(wbStatus.status).toBe(200)
    expect(wbStatus.body.data).toHaveLength(env.SITE_WEIGHBRIDGES.split(',').length)
    expect(wbOverview.status).toBe(200)
    expect(wbOverview.body.data.wb).toHaveProperty('WB1')
    expect(mobileUpdate.status).toBe(200)
    expect(mobileUpdate.body.data).toHaveProperty('updateAvailable')
  })
})
