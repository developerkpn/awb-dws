import bcrypt from 'bcrypt'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import app from '../src/app'
import { prisma } from '../src/config/prisma'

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
  await prisma.weighingTransaction.deleteMany()
  await prisma.registration.deleteMany()
  await prisma.hole.deleteMany()
  await prisma.tank.deleteMany()
  await prisma.rfidCard.deleteMany()
  await prisma.controllerEvent.deleteMany()
  await prisma.controller.deleteMany()
  await prisma.bypassCardTap.deleteMany()
  await prisma.flowStage.deleteMany()
  await prisma.flow.deleteMany()
  await prisma.commodity.deleteMany()
  await prisma.fcmToken.deleteMany()
  await prisma.authToken.deleteMany()
  await prisma.userRole.deleteMany()
  await prisma.role.deleteMany()
  await prisma.user.deleteMany()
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
  ])

  const roleByCode = new Map(roles.map((r) => [r.code, r]))

  async function createUser(username: string, roleCodes: string[], isActive = true) {
    const user = await prisma.user.create({
      data: {
        username,
        name: username,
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

async function seedDynamicFlows() {
  const cpo = await prisma.commodity.create({
    data: {
      code: 'CPO',
      name: 'Crude Palm Oil',
    },
  })

  const pk = await prisma.commodity.create({
    data: {
      code: 'PK',
      name: 'Palm Kernel',
    },
  })

  const tank = await prisma.tank.create({
    data: {
      tankNo: 'TK-CPO-01',
      commodityCode: 'CPO',
    },
  })

  const belFlow = await prisma.flow.create({
    data: {
      commodityId: cpo.id,
      transactionType: 'BEL',
      name: 'CPO Purchasing',
    },
  })

  const belWbIn = await prisma.flowStage.create({
    data: {
      flowId: belFlow.id,
      stepOrder: 1,
      stageCode: 'wb_in',
      stageType: 'weighbridge',
      name: 'WB In',
      requiresTapIn: true,
    },
  })

  const belSampling = await prisma.flowStage.create({
    data: {
      flowId: belFlow.id,
      stepOrder: 2,
      stageCode: 'sampling',
      stageType: 'sampling',
      name: 'QC Sampling',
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

  const belLab = await prisma.flowStage.create({
    data: {
      flowId: belFlow.id,
      stepOrder: 3,
      stageCode: 'lab',
      stageType: 'lab',
      name: 'QC Lab',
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

  const belUnloading = await prisma.flowStage.create({
    data: {
      flowId: belFlow.id,
      stepOrder: 4,
      stageCode: 'unloading',
      stageType: 'unloading',
      name: 'Unloading',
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

  const belWbOut = await prisma.flowStage.create({
    data: {
      flowId: belFlow.id,
      stepOrder: 5,
      stageCode: 'wb_out',
      stageType: 'weighbridge',
      name: 'WB Out',
      requiresTapIn: true,
    },
  })

  const julFlow = await prisma.flow.create({
    data: {
      commodityId: cpo.id,
      transactionType: 'JUL',
      name: 'CPO Sales Parallel',
    },
  })

  await prisma.flowStage.create({
    data: {
      flowId: julFlow.id,
      stepOrder: 1,
      stageCode: 'wb_in',
      stageType: 'weighbridge',
      name: 'WB In',
    },
  })

  const julLoading = await prisma.flowStage.create({
    data: {
      flowId: julFlow.id,
      stepOrder: 2,
      parallelGroup: 'sales_parallel',
      stageCode: 'loading',
      stageType: 'loading',
      name: 'Loading',
      config: JSON.stringify({ two_step: false }),
    },
  })

  const julSampling = await prisma.flowStage.create({
    data: {
      flowId: julFlow.id,
      stepOrder: 3,
      parallelGroup: 'sales_parallel',
      stageCode: 'sampling',
      stageType: 'sampling',
      name: 'Sampling',
    },
  })

  await prisma.flowStage.create({
    data: {
      flowId: julFlow.id,
      stepOrder: 4,
      stageCode: 'wb_out',
      stageType: 'weighbridge',
      name: 'WB Out',
    },
  })

  const lsmFlow = await prisma.flow.create({
    data: {
      commodityId: pk.id,
      transactionType: 'LSM',
      name: 'PK Langsir Masuk Skip QC',
    },
  })

  await prisma.flowStage.create({
    data: {
      flowId: lsmFlow.id,
      stepOrder: 1,
      stageCode: 'wb_in',
      stageType: 'weighbridge',
      name: 'WB In',
    },
  })

  const lsmInspection = await prisma.flowStage.create({
    data: {
      flowId: lsmFlow.id,
      stepOrder: 2,
      stageCode: 'inspection',
      stageType: 'inspection',
      name: 'Inspection',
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

  await prisma.flowStage.create({
    data: {
      flowId: lsmFlow.id,
      stepOrder: 3,
      stageCode: 'sampling',
      stageType: 'sampling',
      name: 'Sampling',
      isOptional: true,
    },
  })

  await prisma.flowStage.create({
    data: {
      flowId: lsmFlow.id,
      stepOrder: 4,
      stageCode: 'lab',
      stageType: 'lab',
      name: 'Lab',
      isOptional: true,
    },
  })

  const lsmUnloading = await prisma.flowStage.create({
    data: {
      flowId: lsmFlow.id,
      stepOrder: 5,
      stageCode: 'unloading',
      stageType: 'unloading',
      name: 'Unloading',
      canHold: true,
      maxRetries: 2,
      config: JSON.stringify({
        hold_action: 'resample',
        resample_target_stage_code: 'sampling',
      }),
    },
  })

  await prisma.flowStage.create({
    data: {
      flowId: lsmFlow.id,
      stepOrder: 6,
      stageCode: 'wb_out',
      stageType: 'weighbridge',
      name: 'WB Out',
    },
  })

  return {
    tank,
    belFlow,
    belWbIn,
    belSampling,
    belLab,
    belUnloading,
    belWbOut,
    julFlow,
    julLoading,
    julSampling,
    lsmFlow,
    lsmInspection,
    lsmUnloading,
  }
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

  it('authenticates mobile users, returns roles, and blocks writes for ho_manager', async () => {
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
  })

  it('enforces SIM-only blacklist check with 422 on license_number during registration', async () => {
    await seedDynamicFlows()
    const managerToken = await loginAs('manager')

    const infraction = await prisma.driverInfraction.create({
      data: {
        licenseNumber: 'SIM-998877',
        driverName: 'Budi Santoso',
        plateNumber: 'B 1234 XYZ',
        gateType: 'IN',
        status: 'flagged',
      },
    })

    const listRes = await request(app)
      .get('/api/manager/driver-blacklist')
      .set('Authorization', `Bearer ${managerToken}`)

    expect(listRes.status).toBe(200)
    expect(listRes.body.data).toHaveLength(1)

    const blRes = await request(app)
      .post(`/api/manager/driver-blacklist/${infraction.id}/blacklist`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ remarks: 'Turun dari kabin saat penimbangan' })

    expect(blRes.status).toBe(200)

    const blockedReg = await request(app).post('/api/registration').send({
      license_number: 'sim 998877',
      driver_name: 'Orang Lain',
      plate_number: 'B 1111 AA',
      commodity_code: 'CPO',
      transaction_type: 'BEL',
      card_no: 'CARD-01',
    })

    expect(blockedReg.status).toBe(422)
    expect(blockedReg.body.success).toBe(false)
    expect(blockedReg.body.message).toContain('Turun dari kabin saat penimbangan')
    expect(blockedReg.body.errors).toHaveProperty('license_number')

    const sameNameDifferentSim = await request(app).post('/api/registration').send({
      license_number: 'SIM-111222',
      driver_name: 'Budi Santoso',
      plate_number: 'B 2222 BB',
      commodity_code: 'CPO',
      transaction_type: 'BEL',
      card_no: 'CARD-02',
    })

    expect(sameNameDifferentSim.status).toBe(201)

    const unblRes = await request(app)
      .post(`/api/manager/driver-blacklist/${infraction.id}/unblacklist`)
      .set('Authorization', `Bearer ${managerToken}`)

    expect(unblRes.status).toBe(200)

    const unblockedReg = await request(app).post('/api/registration').send({
      license_number: 'SIM-998877',
      driver_name: 'Budi Santoso',
      plate_number: 'B 1234 XYZ',
      commodity_code: 'CPO',
      transaction_type: 'BEL',
      card_no: 'CARD-03',
    })

    expect(unblockedReg.status).toBe(201)
  })

  it('runs DB-driven Purchasing flow with local weighing data, Lab Hold BA PDF, two-step, and reports', async () => {
    const flows = await seedDynamicFlows()
    const samplerToken = await loginAs('sampler')
    const analystToken = await loginAs('analyst')
    const loaderToken = await loginAs('loader')
    const labLeaderToken = await loginAs('lab_leader')
    const managerToken = await loginAs('manager')

    const regRes = await request(app).post('/api/registration').send({
      license_number: 'SIM-777001',
      driver_name: 'Supir CPO',
      plate_number: 'BK 9001 XA',
      commodity_code: 'CPO',
      transaction_type: 'BEL',
      wb_ticket_no: 'GP-2026-0001',
      do_wb_number: 'DO-001',
      contract_no: 'CTR-001',
      tonase_kebun: 25400,
      vendor_name: 'PT Kebun Jaya',
      card_no: 'CARD-BEL-1',
    })

    expect(regRes.status).toBe(201)
    const regId = regRes.body.data.registration_id as string

    await prisma.weighingTransaction.update({
      where: { registrationId: regId },
      data: {
        weightIn: 35000,
        weightOut: 10000,
        netWeight: 25000,
        vendorFfa: 3.8,
        vendorMoisture: 0.18,
      },
    })

    // Advance past wb_in to sampling as WB completed
    await prisma.registration.update({
      where: { id: regId },
      data: {
        currentStageIndex: flows.belSampling.stepOrder,
        registStatus: 'active',
      },
    })

    const dashRes = await request(app)
      .get('/api/dashboard/stations')
      .set('Authorization', `Bearer ${samplerToken}`)

    expect(dashRes.status).toBe(200)

    const cpoSamplingTile = dashRes.body.data.find(
      (x: { station: string; commodity_code: string }) =>
        x.station === 'sampling' && x.commodity_code === 'CPO',
    )

    expect(cpoSamplingTile.statistics.waiting).toBe(1)
    expect(cpoSamplingTile.statistics.identity_ok).toBe(true)

    const supplierRes = await request(app)
      .get('/api/stations/sampling/supplier-info?commodity=CPO&ticket=GP-2026-0001')
      .set('Authorization', `Bearer ${samplerToken}`)

    expect(supplierRes.status).toBe(200)
    expect(supplierRes.body.data.do_no).toBe('DO-001')
    expect(supplierRes.body.data.tonnage_kg).toBe(25400)
    expect(supplierRes.body.data.quality).toHaveLength(2)

    // Manual tap by manager because sampling requires tap in
    const manualTapRes = await request(app)
      .post(`/api/manager/registrations/${regId}/manual-tap`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ notes: 'Reader sampling rusak' })

    expect(manualTapRes.status).toBe(200)

    const submitSampling = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${samplerToken}`)
      .send({
        registration_id: regId,
        status: 'approved',
        data: { sample_code: 'SMP-01' },
        photos: ['data:image/jpeg;base64,aGVsbG8='],
      })

    expect(submitSampling.status).toBe(200)

    // Lab Hold Out Spec -> generates BA F/QC-006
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
    expect(labHoldRes.body.ba_number).toContain('/QC/BA/CPO/')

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

    // Second decision attempt from analyst must fail 422 (first decision wins)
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

    // Unloading two-step (Start -> Finish)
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
        data: { tank_id: flows.tank.id },
      })

    expect(finishWithoutStart.status).toBe(422)

    const startRes = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${loaderToken}`)
      .send({
        registration_id: regId,
        status: 'started',
        data: { tank_id: flows.tank.id },
      })

    expect(startRes.status).toBe(200)

    const finishRes = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${loaderToken}`)
      .send({
        registration_id: regId,
        status: 'approved',
        data: { tank_id: flows.tank.id },
      })

    expect(finishRes.status).toBe(200)

    const tankTonnageRes = await request(app)
      .get('/api/stations/loading/tank-tonnage?commodity=CPO')
      .set('Authorization', `Bearer ${loaderToken}`)

    expect(tankTonnageRes.status).toBe(200)
    expect(tankTonnageRes.body.data.tanks[0].tank).toBe('TK-CPO-01')
    expect(tankTonnageRes.body.data.tanks[0].unloading_kg).toBe(25000)

    const detailRes = await request(app)
      .get(`/api/manager/registrations/${regId}`)
      .set('Authorization', `Bearer ${managerToken}`)

    expect(detailRes.status).toBe(200)
    expect(detailRes.body.data.header.current_stage_index).toBe(flows.belWbOut.stepOrder)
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
    const flows = await seedDynamicFlows()
    const loaderToken = await loginAs('loader')
    const samplerToken = await loginAs('sampler')

    // 1. JUL Parallel Group: stays on pivot until ALL siblings approve
    const julRegRes = await request(app).post('/api/registration').send({
      license_number: 'SIM-PAR-01',
      driver_name: 'Supir JUL',
      plate_number: 'BK 7001 JL',
      commodity_code: 'CPO',
      transaction_type: 'JUL',
    })

    expect(julRegRes.status).toBe(201)
    const julRegId = julRegRes.body.data.registration_id as string

    await prisma.registration.update({
      where: { id: julRegId },
      data: {
        currentStageIndex: flows.julLoading.stepOrder,
        registStatus: 'active',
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

    expect(stillInGroup?.currentStageIndex).toBe(flows.julLoading.stepOrder)

    const approveSampling = await request(app)
      .post('/api/stages/submit')
      .set('Authorization', `Bearer ${samplerToken}`)
      .send({
        registration_id: julRegId,
        stage_code: 'sampling',
        status: 'approved',
      })

    expect(approveSampling.status).toBe(200)

    const advancedToWbOut = await prisma.registration.findUnique({
      where: { id: julRegId },
    })

    expect(advancedToWbOut?.currentStageIndex).toBe(4)

    // 2. LSM Optional Skip: run_qc = false skips sampling and lab directly to unloading
    const lsmRegRes = await request(app).post('/api/registration').send({
      license_number: 'SIM-SKIP-01',
      driver_name: 'Supir LSM',
      plate_number: 'BK 8001 LS',
      commodity_code: 'PK',
      transaction_type: 'LSM',
    })

    const lsmRegId = lsmRegRes.body.data.registration_id as string

    await prisma.registration.update({
      where: { id: lsmRegId },
      data: {
        currentStageIndex: flows.lsmInspection.stepOrder,
        registStatus: 'active',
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

    expect(landedOnUnloading?.currentStageIndex).toBe(flows.lsmUnloading.stepOrder)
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
    expect(wbStatus.body.data).toHaveLength(3)
    expect(wbOverview.status).toBe(200)
    expect(wbOverview.body.data.wb).toHaveProperty('WB1')
    expect(mobileUpdate.status).toBe(200)
    expect(mobileUpdate.body.data).toHaveProperty('updateAvailable')
  })
})
