import { parseStageConfig, primaryDoOf } from '../../lib/flow-helpers'
import { MobileApiError, safeJsonParse, toWibDateTimeString } from '../../lib/mobile-response'
import { buildBeritaAcaraPdf } from '../../lib/pdf'
import journeyService from '../journey/journey.service'
import stageRepository from '../stage/stage.repository'
import { settleLabHold } from '../stage/stage.service'
import labLeaderRepository from './lab-leader.repository'
import type { MobileAuthUser } from '../../types/tcs'

const LAB_LEADER_ROLES = ['shift_lab_leader', 'admin']

function assertLabLeader(user: MobileAuthUser | undefined): MobileAuthUser {
  if (!user || !user.roles.some((r) => LAB_LEADER_ROLES.includes(r))) {
    throw new MobileApiError('Access denied. Shift Lab Leader role required.', 403)
  }

  return user
}

function formatSpecText(min: number | null, max: number | null): string | null {
  if (min !== null && max !== null) {
    return `${min}–${max}`
  }

  if (max !== null) {
    return `maks ${max}`
  }

  if (min !== null) {
    return `min ${min}`
  }

  return null
}

function buildLabParameters(
  stageConfigRaw: string | null | undefined,
  labData: Record<string, unknown>,
) {
  const config = parseStageConfig(stageConfigRaw)
  const fields = config.fields ?? []

  return fields
    .filter((f) => f.name && f.name !== 'remarks')
    .map((f) => {
      const val = labData[f.name] ?? null
      const min = typeof f.spec_min === 'number' ? f.spec_min : null
      const max = typeof f.spec_max === 'number' ? f.spec_max : null
      const numVal = val !== null && val !== '' ? Number(val) : Number.NaN

      const outOfSpec =
        Number.isFinite(numVal) &&
        ((min !== null && numVal < min) || (max !== null && numVal > max))

      return {
        name: f.name,
        label: f.label ?? f.name,
        value: val === null ? '' : String(val),
        spec_min: min,
        spec_max: max,
        out_of_spec: outOfSpec,
        spec_text: formatSpecText(min, max),
      }
    })
}

const service = {
  async listHolds(user: MobileAuthUser, commodityCode?: string) {
    assertLabLeader(user)

    const [filteredRows, allHeldRows] = await Promise.all([
      labLeaderRepository.findHeldAtLab(commodityCode),
      commodityCode ? labLeaderRepository.findHeldAtLab(undefined) : Promise.resolve(null),
    ])

    const sourceForChoices = allHeldRows ?? filteredRows

    const choiceMap = new Map<
      string,
      { commodity_code: string; commodity_name: string; count: number }
    >()

    for (const reg of sourceForChoices) {
      const firstDo = primaryDoOf(reg.dos)
      const code = (firstDo?.commodityCode ?? '').toUpperCase() || 'UNKNOWN'
      const name = firstDo?.commodityName ?? code

      const existing = choiceMap.get(code) ?? {
        commodity_code: code,
        commodity_name: name,
        count: 0,
      }

      existing.count += 1
      choiceMap.set(code, existing)
    }

    const nowMs = Date.now()

    const items = filteredRows
      .map((reg) => {
        const firstDo = primaryDoOf(reg.dos)

        const holdSub = reg.submissions.find(
          (s) =>
            s.flowCode === reg.flowCode &&
            s.stageCode === reg.holdStageCode &&
            s.cycleCount === reg.cycleCount &&
            s.retryCounter === reg.retryCounter &&
            s.status === 'hold',
        )

        const labData = safeJsonParse<Record<string, unknown>>(holdSub?.submittedData, {})
        const params = buildLabParameters(reg.holdStage?.config, labData)
        const outOfSpecCount = params.filter((p) => p.out_of_spec).length

        const ba = holdSub
          ? reg.labBeritaAcaras.find((b) => b.holdSubmissionId === holdSub.id)
          : undefined

        const photos = reg.stagePhotos
          .filter(
            (p) =>
              p.flowCode === reg.flowCode &&
              p.stageCode === reg.holdStageCode &&
              p.cycleCount === reg.cycleCount &&
              p.retryCounter === reg.retryCounter,
          )
          .map((p) => `/api/manager/photos/${p.id}`)

        const heldAt = holdSub?.submittedAt ?? null

        return {
          registration_id: reg.id,
          wb_ticket_no: reg.number,
          plate_number: reg.plateNumber,
          driver_name: reg.driverName ?? '',
          transaction_type: firstDo?.transactionCode ?? '',
          commodity_code: (firstDo?.commodityCode ?? '').toUpperCase(),
          commodity_name: firstDo?.commodityName ?? '',
          vendor_name: firstDo?.relationName ?? '',
          held_at: heldAt ? heldAt.toISOString() : null,
          held_by: holdSub?.submittedBy ?? '-',
          hold_duration_minutes: heldAt
            ? Math.max(0, Math.floor((nowMs - heldAt.getTime()) / 60000))
            : null,
          spec_status: holdSub?.specStatus ?? null,
          ba_number: ba?.baNumber ?? null,
          has_ba_pdf: Boolean(ba),
          remarks: holdSub?.remarks ?? null,
          lab_data: labData,
          lab_parameters: params,
          out_of_spec_count: outOfSpecCount,
          photos,
        }
      })
      .sort((a, b) => (a.held_at ?? '').localeCompare(b.held_at ?? ''))

    return {
      data: items,
      commodities: [...choiceMap.values()],
    }
  },

  async listHistory(user: MobileAuthUser, commodityCode?: string, limit = 50) {
    assertLabLeader(user)
    const decisions = await labLeaderRepository.findHoldDecisions(commodityCode, limit)

    return decisions.map((d) => {
      const firstDo = primaryDoOf(d.registration.dos)

      return {
        registration_id: d.registrationId,
        wb_ticket_no: d.registration.number,
        plate_number: d.registration.plateNumber,
        driver_name: d.registration.driverName ?? '',
        transaction_type: firstDo?.transactionCode ?? '',
        commodity_code: (firstDo?.commodityCode ?? '').toUpperCase(),
        commodity_name: firstDo?.commodityName ?? '',
        vendor_name: firstDo?.relationName ?? null,
        decision_id: d.id,
        decision: d.decision,
        spec_status: d.specStatus,
        random_check: d.randomCheck,
        decided_by: d.decidedBy,
        decided_role: d.decidedRole,
        decided_via: d.decidedVia,
        decided_at: d.decidedAt.toISOString(),
        note: d.note,
        ba_number: d.baNumber,
        held_by: d.heldBy,
        held_at: d.heldAt ? d.heldAt.toISOString() : null,
      }
    })
  },

  async decideHold(
    user: MobileAuthUser,
    registrationId: string,
    input: {
      decision: 'approve' | 'reject'
      note?: string | null
      notes?: string | null
      ba_number?: string | null
    },
  ) {
    assertLabLeader(user)

    const note = (input.note ?? input.notes ?? '').trim() || null
    const baNumber = input.ba_number?.trim() || null
    const leaderRole = user.roles.includes('shift_lab_leader') ? 'shift_lab_leader' : 'admin'
    const now = new Date()

    const decisionRow = await stageRepository.runInTransaction(async (tx) => {
      const reg = await stageRepository.findRegistrationWithFlow(registrationId, tx)

      if (!reg) {
        throw new MobileApiError('Registration not found.', 404)
      }

      if (reg.status !== 'ON_HOLD' || reg.holdStage?.stageCode !== 'lab') {
        const labStageCodes = reg.flow.stages
          .filter((s) => s.stageCode === 'lab')
          .map((s) => s.stageCode)

        const settled = await stageRepository.findLatestLabSettlement(
          reg.id,
          reg.flowCode,
          labStageCodes,
          reg.cycleCount,
          reg.retryCounter,
        )

        const decidedBy = settled?.submittedBy ?? null

        throw new MobileApiError(
          decidedBy
            ? `Hold ini sudah diputuskan oleh ${decidedBy}.`
            : 'Truk ini sudah tidak menunggu keputusan Hold Lab.',
          422,
          undefined,
          { lab_hold_decided_by: decidedBy },
        )
      }

      // Two leaders deciding at once: the second blocks here and finds the row already changed.
      if (!(await stageRepository.claimRegistration(reg.id, reg.updatedAt, tx))) {
        throw new MobileApiError('Hold ini baru saja diputuskan. Muat ulang lalu coba lagi.', 409)
      }

      const holdStage = reg.holdStage!

      const holdSub = await stageRepository.findLatestHoldSubmission(
        reg.id,
        holdStage.flowCode,
        holdStage.stageCode,
        reg.cycleCount,
        reg.retryCounter,
        tx,
      )

      const submittedData = safeJsonParse<Record<string, unknown>>(holdSub?.submittedData, {})

      const submission = await stageRepository.createSubmission(
        {
          registrationId: reg.id,
          flowCode: holdStage.flowCode,
          stageCode: holdStage.stageCode,
          status: input.decision === 'approve' ? 'approved' : 'rejected',
          submittedData: JSON.stringify(submittedData),
          remarks: note,
          submittedBy: user.username,
          submittedAt: now,
          cycleCount: reg.cycleCount,
          retryCounter: reg.retryCounter,
          specStatus: holdSub?.specStatus ?? 'out_spec',
        },
        tx,
      )

      return settleLabHold(
        {
          registration: reg,
          stage: holdStage,
          decisionStatus: input.decision === 'approve' ? 'approved' : 'rejected',
          decisionSubmissionId: submission.id,
          submittedData,
          remarks: note,
          specStatus: submission.specStatus,
          decidedByUsername: user.username,
          decidedByUserId: user.id,
          decidedRole: leaderRole,
          decidedVia: 'lab_leader',
          baNumber,
          decidedAt: now,
          cycleCount: reg.cycleCount,
          retryCounter: reg.retryCounter,
        },
        tx,
      )
    })

    let message = 'Hold di-approve. Truk lanjut ke proses berikutnya.'

    if (decisionRow.decision === 'reject') {
      message = 'Hold di-reject. Truk diarahkan ke WB Out.'
    } else if (decisionRow.randomCheck) {
      message = 'Hold di-approve. Truk terpilih random check dan menunggu keputusan manager.'
    }

    return {
      message,
      random_check: decisionRow.randomCheck,
      data: {
        decision_id: decisionRow.id,
        decision: decisionRow.decision,
        spec_status: decisionRow.specStatus,
        random_check: decisionRow.randomCheck,
        decided_by: decisionRow.decidedBy,
        decided_role: decisionRow.decidedRole,
        decided_via: decisionRow.decidedVia,
        decided_at: decisionRow.decidedAt.toISOString(),
        note: decisionRow.note,
        ba_number: decisionRow.baNumber,
        held_by: decisionRow.heldBy,
        held_at: decisionRow.heldAt ? decisionRow.heldAt.toISOString() : null,
      },
    }
  },

  async buildBaPdf(user: MobileAuthUser, registrationId: string, decisionId?: string) {
    assertLabLeader(user)
    const reg = await labLeaderRepository.findRegistrationForBaPdf(registrationId)

    if (!reg) {
      throw new MobileApiError('Registration not found.', 404)
    }

    const decision = decisionId
      ? reg.labHoldDecisions.find((d) => d.id === decisionId)
      : reg.labHoldDecisions[0]

    const ba =
      (decision ? reg.labBeritaAcaras.find((b) => b.decisionId === decision.id) : undefined) ??
      reg.labBeritaAcaras[0]

    const labStage = reg.flow.stages.find((s) => s.stageCode === 'lab')

    const holdSub =
      (ba ? reg.submissions.find((s) => s.id === ba.holdSubmissionId) : undefined) ??
      reg.submissions.find((s) => s.status === 'hold')

    if (!ba && !holdSub) {
      throw new MobileApiError('Berita Acara tidak ditemukan untuk registrasi ini.', 404)
    }

    const labData = safeJsonParse<Record<string, unknown>>(holdSub?.submittedData, {})
    const params = buildLabParameters(labStage?.config, labData)

    const firstDo = primaryDoOf(reg.dos)

    const baNumber =
      ba?.baNumber ?? decision?.baNumber ?? `DRAFT-${reg.number || reg.id.slice(0, 8)}`

    const pdfBytes = buildBeritaAcaraPdf({
      baNumber,
      formNo: ba?.formNo ?? 'F/QC-006',
      registrationId: reg.id,
      wbTicketNo: reg.number,
      plateNumber: reg.plateNumber,
      driverName: reg.driverName ?? '-',
      vendorName: firstDo?.relationName ?? '-',
      commodityCode: (firstDo?.commodityCode ?? '').toUpperCase(),
      commodityName: firstDo?.commodityName ?? '',
      heldByName: ba?.heldByName ?? holdSub?.submittedBy ?? '-',
      heldAtWib: toWibDateTimeString(ba?.heldAt ?? holdSub?.submittedAt ?? new Date()),
      holdRemarks: ba?.holdRemarks ?? holdSub?.remarks ?? null,
      parameters: params.map((p) => ({
        label: p.label,
        value: p.value,
        specText: p.spec_text,
        outOfSpec: p.out_of_spec,
      })),
      decision: decision?.decision ?? null,
      decidedBy: decision?.decidedBy ?? null,
      decidedAtWib: decision ? toWibDateTimeString(decision.decidedAt) : null,
      decisionNote: decision?.note ?? null,
    })

    const safeFilename = `BA-${baNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`

    return {
      filename: safeFilename,
      bytes: pdfBytes,
    }
  },

  async registerFcmToken(user: MobileAuthUser, input: { device_token: string; platform?: string }) {
    assertLabLeader(user)
    await labLeaderRepository.upsertFcmToken(user.id, input.device_token, input.platform)
  },
}

export default {
  ...service,
  decideHold(...args: Parameters<typeof service.decideHold>) {
    const [user, registrationId, input] = args

    return journeyService.around(
      {
        registrationId,
        event: 'LAB_HOLD_DECIDED',
        source: 'MOBILE',
        doneBy: user.id,
        actor: user.username,
        message: (input.note ?? input.notes ?? '').trim() || null,
        detail: {
          decision: input.decision,
          baNumber: input.ba_number?.trim() || null,
        },
      },
      () => service.decideHold(...args),
    )
  },
}
