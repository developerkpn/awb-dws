import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ExcelJS from 'exceljs'
import { CustomError } from '@awb/server-core'
import {
  decimalToNumber,
  isRegistrationActive,
  parseStageFlags,
  presentTcsRegistStatus,
  primaryDoOf,
  resolveCurrentStage,
  resolvePivotStepOrder,
  skippedStageCodesFromFlags,
  TERMINAL_STATUSES,
  toTcsStatus,
} from '../../lib/flow-helpers'
import { allowedStagesForManager, assertManagerUser } from '../../lib/manager-scope'
import { SAFE_PHOTO_PREFIX, isValidPhotoSignature, signedPhotoUrl } from '../../lib/photo-url'
import {
  millReportRangeUtc,
  MobileApiError,
  safeJsonParse,
  toWibDateTimeString,
  wibDayRangeUtc,
} from '../../lib/mobile-response'
import { computeTankTonnageRows } from '../../lib/tank-tonnage'
import cctvService from '../cctv/cctv.service'
import stageRepository from '../stage/stage.repository'
import holdRepository from '../weighbridge/hold.repository'
import holdService from '../weighbridge/hold.service'
import laneRepository from '../weighbridge/lane.repository'
import { sendBackAfterEnd } from '../weighbridge/weighbridge.service'
import journeyService from '../journey/journey.service'
import laneService from '../weighbridge/lane.service'
import { progressAfterStageApproval, routeRejectedRegistration } from '../stage/stage.service'
import managerRepository from './manager.repository'
import type { ManagerAttentionFlags, MobileAuthUser } from '../../types/tcs'
import { reportDayStart } from '../../lib/plant-time'

const MAX_LIST_ROWS = 300

const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  BEL: 'Pembelian (Purchasing)',
  JUL: 'Penjualan (Sales)',
  LSM: 'Langsir Masuk',
  LSK: 'Langsir Keluar',
}

function normalizeArrayParam(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => v.trim()).filter(Boolean)
  }

  if (typeof value === 'string' && value.trim()) {
    return value
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)
  }

  return []
}

function computeAttentionFlags(
  reg: {
    status: string
    cctvValidation: boolean | null
    cctvValidationOut: boolean | null
    cctvOverrideApproved: boolean
    cctvFailureSeverity: string | null
    managerChecks: Array<{
      checkStatus: string
      stage: { stageCode: string } | null
    }>
    cctvLogs?: Array<{ severity: string | null }>
    readoptRequests?: Array<{ status: string }>
  },
  allowedStages: string[] | null,
): ManagerAttentionFlags {
  const isOnHold = reg.status === 'ON_HOLD'
  const isRejected = reg.status === 'REJECTED'

  const pendingCheck = reg.managerChecks.some((c) => {
    if (c.checkStatus !== 'PENDING') {
      return false
    }

    if (allowedStages === null) {
      return true
    }

    return c.stage ? allowedStages.includes(c.stage.stageCode) : true
  })

  const worstCctvSeverity = reg.cctvFailureSeverity

  const hasCctvFail =
    !reg.cctvOverrideApproved &&
    (reg.cctvValidation === false || reg.cctvValidationOut === false) &&
    worstCctvSeverity !== 'warning'

  let cctvFailed = hasCctvFail

  if (cctvFailed && allowedStages !== null) {
    const relevantStage = reg.cctvValidationOut === false ? 'wb_out' : 'wb_in'

    cctvFailed = allowedStages.includes(relevantStage)
  }

  const hasPendingReadopt = (reg.readoptRequests ?? []).some((r) => r.status === 'PENDING')

  return {
    is_on_hold: isOnHold,
    is_rejected: isRejected,
    cctv_failed: cctvFailed,
    has_pending_manager_check: pendingCheck,
    has_pending_readopt: hasPendingReadopt,
  }
}

function hasAttention(flags: ManagerAttentionFlags): boolean {
  return flags.cctv_failed || flags.has_pending_manager_check
}

function resolveQcSpecStatus(reg: {
  cycleCount: number
  submissions: Array<{
    cycleCount: number
    retryCounter: number
    submittedAt: Date
    status: string
    specStatus: string | null
    stage: { stageCode: string } | null
  }>
}): string | null {
  const latestLab = reg.submissions
    .filter(
      (s) =>
        s.cycleCount === reg.cycleCount &&
        s.stage?.stageCode === 'lab' &&
        ['approved', 'rejected', 'hold'].includes(s.status),
    )
    .sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime())[0]

  if (!latestLab) {
    return null
  }

  if (latestLab.specStatus === 'in_spec') {
    return 'in_spec'
  }

  if (latestLab.specStatus === 'out_spec') {
    if (latestLab.status === 'approved') {
      return 'out_spec_approved'
    }

    if (latestLab.status === 'rejected') {
      return 'out_spec_rejected'
    }

    if (latestLab.status === 'hold') {
      return 'out_spec_waiting'
    }
  }

  return null
}

function resolveReportSpecStatus(reg: {
  status: string
  cycleCount: number
  submissions: Array<{
    cycleCount: number
    submittedAt: Date
    status: string
    specStatus: string | null
    stage: { stageCode: string } | null
  }>
}): string | null {
  const labSubs = reg.submissions.filter(
    (s) =>
      s.cycleCount === reg.cycleCount &&
      s.stage?.stageCode === 'lab' &&
      ['approved', 'rejected', 'hold'].includes(s.status),
  )

  const latestLab = [...labSubs].sort(
    (a, b) => b.submittedAt.getTime() - a.submittedAt.getTime(),
  )[0]

  if (!latestLab || (latestLab.status === 'hold' && reg.status !== 'REJECTED')) {
    return null
  }

  let spec = latestLab.specStatus

  if (!spec) {
    const held = labSubs.some((s) => s.status === 'hold')

    spec = held ? 'out_spec' : 'in_spec'
  }

  if (spec !== 'in_spec' && spec !== 'out_spec') {
    return null
  }

  const rejected = reg.status === 'REJECTED' || latestLab.status === 'rejected'

  return `${spec}${rejected ? '_rejected' : '_approved'}`
}

/** A manager's decision on a truck, logged on its journey; a held weight logs its own decision. */
function decided(
  user: MobileAuthUser,
  registrationId: string,
  detail: Record<string, unknown>,
  notes: string | null | undefined,
) {
  return {
    registrationId,
    event: 'MANAGER_DECIDED' as const,
    source: 'MOBILE' as const,
    doneBy: user.id,
    actor: user.username,
    message: notes?.trim() || null,
    detail,
  }
}

const service = {
  async overview(user: MobileAuthUser, query: { date_from?: string; date_to?: string }) {
    assertManagerUser(user)
    const allowedStages = allowedStagesForManager(user.roles)
    const hasDateScope = Boolean(query.date_from || query.date_to)
    const startRange = query.date_from ? wibDayRangeUtc(query.date_from).start : undefined

    const endRange = query.date_to
      ? wibDayRangeUtc(query.date_to).end
      : query.date_from
        ? wibDayRangeUtc(query.date_from).end
        : undefined

    const [inMill, attentionSet] = await Promise.all([
      managerRepository.findNonTerminalRegistrations(startRange, endRange),
      hasDateScope ? managerRepository.findNonTerminalRegistrations() : Promise.resolve(null),
    ])

    const attentionRows = attentionSet ?? inMill
    const active = inMill.filter((r) => isRegistrationActive(r.status)).length
    const onHold = inMill.filter((r) => r.status === 'ON_HOLD').length

    let needsAttention = 0
    let attnRandomCheck = 0
    let attnCctv = 0

    for (const reg of attentionRows) {
      const flags = computeAttentionFlags(reg, allowedStages)

      if (hasAttention(flags)) {
        needsAttention++
      }

      if (flags.has_pending_manager_check) {
        attnRandomCheck++
      }

      if (flags.cctv_failed) {
        attnCctv++
      }
    }

    const todayRange = wibDayRangeUtc()

    const completedToday = hasDateScope
      ? await managerRepository.countCompletedRegistrations(
          startRange ?? todayRange.start,
          endRange ?? todayRange.end,
          false,
        )
      : await managerRepository.countCompletedRegistrations(todayRange.start, todayRange.end, true)

    const stageCountsMap = new Map<
      string,
      { stage_code: string; stage_name: string; count: number }
    >()

    const commoditiesMap = new Map<
      string,
      { commodity_code: string; commodity_name: string; count: number }
    >()

    for (const reg of inMill) {
      const stage = resolveCurrentStage(reg.flow.stages, reg.stageCode)
      const firstDo = primaryDoOf(reg.dos)

      if (stage && stage.stageType !== 'gate_only') {
        const entry = stageCountsMap.get(stage.stageCode) ?? {
          stage_code: stage.stageCode,
          stage_name: stage.name,
          count: 0,
        }

        entry.count++
        stageCountsMap.set(stage.stageCode, entry)
      }

      const commCode = (firstDo?.commodityCode ?? '').toUpperCase() || 'UNKNOWN'
      const commName = firstDo?.commodityName || commCode

      const commEntry = commoditiesMap.get(commCode) ?? {
        commodity_code: commCode,
        commodity_name: commName,
        count: 0,
      }

      commEntry.count++
      commoditiesMap.set(commCode, commEntry)
    }

    return {
      kpi: {
        active,
        on_hold: onHold,
        needs_attention: needsAttention,
        completed_today: completedToday,
      },
      attention_reasons: {
        random_check: attnRandomCheck,
        cctv: attnCctv,
      },
      stage_counts: [...stageCountsMap.values()],
      commodities: [...commoditiesMap.values()],
    }
  },

  async registrations(
    user: MobileAuthUser,
    query: {
      search?: string
      qc_status?: string | string[]
      commodity?: string | string[]
      transaction_type?: string
      status?: string
      stage_code?: string
      date_from?: string
      date_to?: string
    },
  ) {
    assertManagerUser(user)
    const allowedStages = allowedStagesForManager(user.roles)
    const commodities = normalizeArrayParam(query.commodity)
    const qcFilters = normalizeArrayParam(query.qc_status)
    const dateFrom = query.date_from ? wibDayRangeUtc(query.date_from).start : undefined

    const dateTo = query.date_to
      ? wibDayRangeUtc(query.date_to).end
      : query.date_from
        ? wibDayRangeUtc(query.date_from).end
        : undefined

    const fetched = await managerRepository.findRegistrationsForList({
      search: query.search,
      commodities,
      transactionType: query.transaction_type,
      status: query.status,
      dateFrom,
      dateTo,
      limit: MAX_LIST_ROWS + 1,
    })

    const truncated = fetched.length > MAX_LIST_ROWS
    let records = truncated ? fetched.slice(0, MAX_LIST_ROWS) : fetched

    if (query.stage_code) {
      records = records.filter((r) => {
        const current = resolveCurrentStage(r.flow.stages, r.stageCode)

        return current?.stageCode === query.stage_code
      })
    }

    if (query.status === 'needs_attention') {
      records = records.filter((r) => hasAttention(computeAttentionFlags(r, allowedStages)))
    } else if (query.status === 'cctv') {
      records = records.filter((r) => computeAttentionFlags(r, allowedStages).cctv_failed)
    }

    if (qcFilters.length > 0 && !qcFilters.includes('all')) {
      records = records.filter((r) => {
        const qcStatus = resolveQcSpecStatus(r)
        const reportSpec = resolveReportSpecStatus(r)

        return (
          (qcStatus && qcFilters.includes(qcStatus)) ||
          (reportSpec && qcFilters.includes(reportSpec))
        )
      })
    }

    const nowMs = Date.now()

    const commoditySummary = new Map<
      string,
      { commodity_code: string; commodity_name: string; count: number }
    >()

    const rows = records.map((r) => {
      const current = resolveCurrentStage(r.flow.stages, r.stageCode)
      const firstDo = primaryDoOf(r.dos)
      const groupCode = (firstDo?.commodityCode ?? '').toUpperCase() || 'UNKNOWN'
      const groupName = firstDo?.commodityName || 'Unknown'

      const summary = commoditySummary.get(groupCode) ?? {
        commodity_code: groupCode,
        commodity_name: groupName,
        count: 0,
      }

      summary.count++
      commoditySummary.set(groupCode, summary)

      const endMs = TERMINAL_STATUSES.includes(r.status as (typeof TERMINAL_STATUSES)[number])
        ? r.updatedAt.getTime()
        : nowMs

      return {
        registration_id: r.id,
        wb_ticket_no: r.number,
        plate_number: r.plateNumber,
        driver_name: r.driverName ?? '',
        commodity_code: groupCode,
        commodity_name: groupName,
        commodity_group_code: groupCode,
        commodity_group_name: groupName,
        transaction_type: firstDo?.transactionCode ?? '',
        transaction_code: firstDo?.transactionCode ?? '',
        regist_status: toTcsStatus(r.status),
        current_stage_code: current?.stageCode ?? null,
        current_stage_name: current?.name ?? null,
        dashboard_status: presentTcsRegistStatus(r.status, r.stageCode),
        qc_spec_status: resolveQcSpecStatus(r),
        report_spec_status: resolveReportSpecStatus(r),
        attention: computeAttentionFlags(r, allowedStages),
        time_in_mill_ms: Math.max(0, endMs - r.registeredAt.getTime()),
        created_at: r.registeredAt.toISOString(),
      }
    })

    return {
      registrations: rows,
      commodities: [...commoditySummary.values()],
      truncated,
    }
  },

  async show(user: MobileAuthUser, id: string, baseUrl: string) {
    assertManagerUser(user)
    const reg = await managerRepository.findRegistrationDetail(id)

    if (!reg) {
      throw new MobileApiError('Registration not found', 404)
    }

    const [tanks, holes] = await managerRepository.findAllTanksAndHoles()
    const tankMap = new Map(tanks.map((t) => [t.id, t.tankNo]))
    const holeMap = new Map(holes.map((h) => [h.id, h.holeNo]))
    const allowedStages = allowedStagesForManager(user.roles)

    const formatSubmittedData = (raw: string | null | undefined) => {
      const parsed = safeJsonParse<Record<string, unknown>>(raw, {})
      const out: Record<string, unknown> = {}

      for (const [k, v] of Object.entries(parsed)) {
        if (k === 'tank_id' && v) {
          out.Tank = tankMap.get(String(v)) ?? String(v)
        } else if (k === 'hole_id' && v) {
          out.Hole = holeMap.get(String(v)) ?? String(v)
        } else {
          out[k] = v
        }
      }

      return out
    }

    const activeCycle = reg.cycleCount
    const current = resolveCurrentStage(reg.flow.stages, reg.stageCode)
    const currentGroup = current?.parallelGroup ?? null

    const currentPivot = current
      ? resolvePivotStepOrder(reg.flow.stages, current)
      : Number.MAX_SAFE_INTEGER

    const skipped = skippedStageCodesFromFlags(reg.stageFlags)

    const latestSubByStage = new Map<string, (typeof reg.submissions)[number]>()

    for (const sub of [...reg.submissions]
      .filter((s) => s.cycleCount === activeCycle)
      .sort(
        (a, b) =>
          b.retryCounter - a.retryCounter ||
          b.submittedAt.getTime() - a.submittedAt.getTime() ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      )) {
      if (!latestSubByStage.has(sub.stageCode)) {
        latestSubByStage.set(sub.stageCode, sub)
      }
    }

    const hasRejection = [...latestSubByStage.values()].some((s) => s.status === 'rejected')

    const exitStageCode =
      reg.flow.stages.find((s) => s.stageCode === 'regist_out')?.stageCode ?? null

    const hasFinishedExit =
      reg.status === 'COMPLETED' ||
      (reg.status === 'REJECTED' &&
        exitStageCode !== null &&
        reg.tapRecords.some(
          (t) =>
            t.stageCode === exitStageCode && t.cycleCount === activeCycle && t.tapType === 'OUT',
        ))

    const endedEarly = ['CANCELLED', 'REJECTED'].includes(reg.status) && !hasFinishedExit

    const flags = parseStageFlags(reg.stageFlags)
    const unrecorded = flags.manual_completion?.unrecorded_stages ?? []

    const timeline = reg.flow.stages.map((stage) => {
      if (stage.isOptional && skipped.includes(stage.stageCode)) {
        return {
          stage_code: stage.stageCode,
          name: stage.name,
          step_order: stage.stepOrder,
          parallel_group: stage.parallelGroup,
          stage_type: stage.stageType,
          requires_cctv: stage.requiresCctv,
          is_current: false,
          is_skipped: true,
          skip_reason: 'optional',
          display_status: 'skipped',
          event_at: null,
          cycle_count: activeCycle,
          retry_count: 0,
          max_retries: stage.maxRetries,
          submission: null,
          photos: [],
          photo_count: 0,
          tap_records: [],
          cctv_logs: [],
          manager_checks: [],
          hold_history: [],
          previous_attempts: [],
        }
      }

      const sub = latestSubByStage.get(stage.stageCode) ?? null
      const stagePivot = resolvePivotStepOrder(reg.flow.stages, stage)
      const approved = sub?.status === 'approved'
      let isCurrent = false
      let display = 'pending'
      let skipReason: string | null = null

      if (currentGroup && stage.parallelGroup === currentGroup) {
        isCurrent = !approved
        display = approved ? 'done' : (sub?.status ?? 'current')
      } else if (stagePivot < currentPivot) {
        isCurrent = false

        if (sub) {
          display = sub.status === 'approved' ? 'done' : sub.status
        } else if (
          (stage.stageType === 'gate_only' || stage.stageType === 'weighbridge') &&
          !unrecorded.includes(stage.stageCode)
        ) {
          display = 'done'
        } else {
          display = 'skipped'
          skipReason = hasRejection ? 'rejected' : 'no_record'
        }
      } else if (stagePivot === currentPivot) {
        isCurrent = true
        display = sub ? (sub.status === 'approved' ? 'done' : sub.status) : 'current'
      }

      if (hasFinishedExit) {
        if (isCurrent && (display === 'current' || display === 'started')) {
          display = 'done'
        }

        isCurrent = false
      }

      if (endedEarly) {
        if (isCurrent) {
          display = reg.status === 'CANCELLED' ? 'cancelled' : 'rejected'
        } else if (display === 'pending') {
          display = 'skipped'
          skipReason = reg.status === 'CANCELLED' ? 'cancelled' : 'rejected'
        }

        isCurrent = false
      }

      const displayedRetry = sub?.retryCounter ?? 0

      const stagePhotos = reg.stagePhotos
        .filter(
          (p) =>
            p.stageCode === stage.stageCode &&
            p.cycleCount === activeCycle &&
            p.retryCounter === displayedRetry,
        )
        .map((p) => ({
          photo_id: p.id,
          photo_url: signedPhotoUrl(baseUrl, p.id),
          photo_sequence: p.photoSequence,
          taken_at: p.takenAt.toISOString(),
          taken_by: p.takenBy,
        }))

      const stageTaps = reg.tapRecords
        .filter((t) => t.stageCode === stage.stageCode && t.cycleCount === activeCycle)
        .map((t) => ({
          tap_id: t.id,
          tap_type: t.tapType,
          card_no: t.cardNumber,
          tapped_at: t.tappedAt.toISOString(),
          tapped_by: t.tappedBy,
          tap_source: t.tapSource,
          notes: t.notes,
        }))

      const stageCctv = reg.cctvLogs
        .filter((c) => c.stageCode === stage.stageCode && c.cycleCount === activeCycle)
        .map((c) => {
          const cctvPhotos = safeJsonParse<string[]>(c.photos, [])

          return {
            cctv_log_id: c.id,
            gate_type: c.gateType,
            is_valid: c.isValid,
            severity: c.severity,
            person_count: c.personCount,
            session_status: c.sessionStatus,
            wb_side: c.wbSide,
            error_message: c.errorMessage,
            override_decision: c.overrideDecision,
            override_by: c.overrideBy,
            override_at: c.overrideAt ? c.overrideAt.toISOString() : null,
            override_notes: c.overrideNotes,
            detection_log: safeJsonParse<Record<string, unknown>>(c.detectionLog, {}),
            created_at: c.createdAt.toISOString(),
            photos: cctvPhotos,
            photo_count: cctvPhotos.length,
          }
        })

      const stageChecks = reg.managerChecks
        .filter((c) => c.stageCode === stage.stageCode && c.cycleCount === activeCycle)
        .map((c) => ({
          check_id: c.id,
          is_random: c.isRandom,
          check_status: c.checkStatus,
          outcome:
            c.checkStatus === 'APPROVE'
              ? 'approved'
              : c.checkStatus === 'REJECT'
                ? 'rejected'
                : 'pending',
          checked_by: c.checkedBy,
        }))

      let eventAt: string | null = sub ? sub.submittedAt.toISOString() : null

      if (!eventAt && stageTaps.length > 0) {
        eventAt = stageTaps[0]!.tapped_at
      }

      if (!eventAt && stage.stageCode === 'regist_in') {
        eventAt = reg.registeredAt.toISOString()
      }

      if (!eventAt && stage.stageCode === 'regist_out' && reg.status === 'COMPLETED') {
        eventAt = reg.checkedOutAt?.toISOString() ?? reg.updatedAt.toISOString()
      }

      const holdHistory = reg.submissions
        .filter((s) => s.stageCode === stage.stageCode && s.status === 'hold')
        .sort((a, b) => a.cycleCount - b.cycleCount || a.retryCounter - b.retryCounter)
        .map((s) => ({
          cycle_count: s.cycleCount,
          retry_counter: s.retryCounter,
          remarks: s.remarks,
          submitted_by: s.submittedBy,
          submitted_at: s.submittedAt.toISOString(),
        }))

      return {
        stage_code: stage.stageCode,
        name: stage.name,
        step_order: stage.stepOrder,
        parallel_group: stage.parallelGroup,
        stage_type: stage.stageType,
        requires_cctv: stage.requiresCctv,
        is_current: isCurrent,
        is_skipped: display === 'skipped',
        skip_reason: display === 'skipped' ? (skipReason ?? 'optional') : null,
        display_status: display,
        event_at: eventAt,
        cycle_count: activeCycle,
        retry_count: displayedRetry,
        max_retries: stage.maxRetries,
        submission: sub
          ? {
              submission_id: sub.id,
              status: sub.status,
              spec_status: sub.specStatus,
              submitted_data: formatSubmittedData(sub.submittedData),
              remarks: sub.remarks,
              submitted_by: sub.submittedBy,
              submitted_at: sub.submittedAt.toISOString(),
              retry_counter: sub.retryCounter,
            }
          : null,
        photos: stagePhotos,
        photo_count: stagePhotos.length,
        tap_records: stageTaps,
        cctv_logs: stageCctv,
        manager_checks: stageChecks,
        hold_history: holdHistory,
        previous_attempts: [],
      }
    })

    const stageByCode = new Map(reg.flow.stages.map((s) => [s.stageCode, s]))

    const managerChecks = reg.managerChecks.map((c) => {
      const stage = stageByCode.get(c.stageCode)
      const photos = safeJsonParse<unknown[]>(c.photos, [])

      return {
        check_id: c.id,
        stage_code: c.stageCode,
        stage_name: stage?.name ?? null,
        cycle_count: c.cycleCount,
        retry_counter: c.retryCounter,
        is_random: c.isRandom,
        check_status: c.checkStatus,
        checked_at: c.checkedAt ? c.checkedAt.toISOString() : null,
        checked_by: c.checkedBy,
        notes: c.notes,
        photo_count: photos.length,
        created_at: c.createdAt.toISOString(),
      }
    })

    const wt = reg.weighing
    const firstDo = primaryDoOf(reg.dos)

    const endMs = TERMINAL_STATUSES.includes(reg.status as (typeof TERMINAL_STATUSES)[number])
      ? reg.updatedAt.getTime()
      : Date.now()

    let manualTapReason: string | null = null

    if (TERMINAL_STATUSES.includes(reg.status as (typeof TERMINAL_STATUSES)[number])) {
      manualTapReason = 'This registration is already closed.'
    } else if (!current) {
      manualTapReason = 'This registration has no current stage.'
    } else if (
      ['wb_in', 'wb_out'].includes(current.stageCode) ||
      current.stageType === 'weighbridge'
    ) {
      manualTapReason = 'WB IN / WB OUT taps are done from the WB page.'
    } else if (current.stageType === 'gate_only') {
      manualTapReason = 'This stage does not use a station tap.'
    } else if (!current.requiresTapIn) {
      manualTapReason = 'This stage does not need a tap.'
    } else if (
      reg.tapRecords.some(
        (t) =>
          t.stageCode === current.stageCode &&
          t.cycleCount === reg.cycleCount &&
          ['IN', 'STATION'].includes(t.tapType),
      )
    ) {
      manualTapReason = 'The truck has already tapped in at this stage.'
    } else if (allowedStages !== null && !allowedStages.includes(current.stageCode)) {
      manualTapReason = 'Not authorized for this stage.'
    }

    const doNumbersJoined =
      reg.dos
        .map((d) => d.doNumber)
        .filter(Boolean)
        .join(', ') ||
      reg.deliveryNote ||
      ''

    return {
      header: {
        registration_id: reg.id,
        wb_ticket_no: reg.number,
        plate_number: reg.plateNumber,
        driver_name: reg.driverName ?? '',
        sim_number: reg.licenseNumber ?? '',
        do_wb_number: firstDo?.doNumber ?? null,
        card_no: reg.cardNumber,
        commodity_code: (firstDo?.commodityCode ?? '').toUpperCase(),
        commodity_name: firstDo?.commodityName ?? '',
        vendor_code: firstDo?.relationCode ?? null,
        vendor_name: firstDo?.relationName ?? null,
        transporter_code: reg.transporterCode,
        transporter_name: reg.transporterName,
        transaction_type: firstDo?.transactionCode ?? '',
        transaction_code: firstDo?.transactionCode ?? '',
        regist_status: toTcsStatus(reg.status),
        dashboard_status: presentTcsRegistStatus(reg.status, reg.stageCode),
        current_stage_index: current?.stepOrder ?? 1,
        cycle_count: reg.cycleCount,
        retry_counter: reg.retryCounter,
        time_in_mill_ms: Math.max(0, endMs - reg.registeredAt.getTime()),
        created_at: reg.registeredAt.toISOString(),
        updated_at: reg.updatedAt.toISOString(),
      },
      weight_bridge: wt
        ? {
            weight_in: decimalToNumber(wt.firstWeightKg),
            weight_out: decimalToNumber(wt.secondWeightKg),
            net: decimalToNumber(wt.netKg),
            tonase_kebun:
              decimalToNumber(reg.otherPartyNet) ?? decimalToNumber(firstDo?.otherPartyNet),
            in_time: wt.firstWeighedAt.toISOString(),
            out_time: wt.secondWeighedAt?.toISOString() ?? null,
            do_numbers: doNumbersJoined,
            contract_no: firstDo?.contractNumber ?? null,
            vendor_ffa: null,
            vendor_moisture: null,
            vendor_dobi: null,
            vendor_iv: null,
          }
        : null,
      cctv: {
        validation_in: reg.cctvValidation,
        validation_out: reg.cctvValidationOut,
        override_approved: reg.cctvOverrideApproved,
        override_approved_at: reg.cctvOverrideApprovedAt
          ? reg.cctvOverrideApprovedAt.toISOString()
          : null,
        override_approved_by: reg.cctvOverrideApprovedBy,
        override_notes: reg.cctvOverrideNotes,
      },
      timeline,
      manager_checks: managerChecks,
      events: [],
      manual_tap: {
        allowed: manualTapReason === null,
        stage_code: current?.stageCode ?? null,
        stage_name: current?.name ?? null,
        reason: manualTapReason,
      },
    }
  },

  async photo(user: MobileAuthUser, photoId: string, baseUrl: string) {
    assertManagerUser(user)
    const photo = await managerRepository.findPhotoById(photoId)

    if (!photo) {
      throw new MobileApiError('Photo not found', 404)
    }

    const raw = photo.photoData
    const stripped = raw.replace(/^data:image\/\w+;base64,/, '')

    return {
      photo_id: photo.id,
      photo_url: signedPhotoUrl(baseUrl, photo.id),
      photo_data: stripped,
      taken_at: photo.takenAt.toISOString(),
      taken_by: photo.takenBy,
    }
  },

  /** The image behind a signed photo_url; the signature stands in for the Bearer token. */
  async photoImage(photoId: string, expires: number, sig: string) {
    if (!isValidPhotoSignature(photoId, expires, sig)) {
      throw new MobileApiError('Invalid or expired photo link', 403)
    }

    const photo = await managerRepository.findPhotoById(photoId)

    if (!photo) {
      throw new MobileApiError('Photo not found', 404)
    }

    const match = SAFE_PHOTO_PREFIX.exec(photo.photoData)

    if (!match && photo.photoData.startsWith('data:')) {
      throw new MobileApiError('Unsupported photo type', 415)
    }

    return {
      contentType: !match || match[1] === 'jpg' ? 'image/jpeg' : `image/${match[1]}`,
      bytes: Buffer.from(photo.photoData.slice(match?.[0].length ?? 0), 'base64'),
    }
  },

  cctvPhoto(user: MobileAuthUser, rawPath: string): Buffer {
    assertManagerUser(user)

    const cleaned = rawPath
      .replace(/\\/g, '/')
      .replace(/^public\//, '')
      .replace(/^\//, '')

    if (!cleaned.startsWith('hasil_deteksi') || cleaned.includes('..')) {
      throw new MobileApiError('Forbidden path', 403)
    }

    const fullPath = resolve(process.cwd(), 'public', cleaned)

    if (!existsSync(fullPath)) {
      throw new MobileApiError(`File not found at: ${cleaned}`, 404)
    }

    return readFileSync(fullPath)
  },

  async decideManagerCheck(
    user: MobileAuthUser,
    checkId: string,
    decision: 'approve' | 'send_back' | 'reject',
    notes?: string | null,
  ) {
    assertManagerUser(user)
    const check = await managerRepository.findManagerCheckWithRegistration(checkId)

    if (!check) {
      throw new MobileApiError('Check not found', 404)
    }

    if (check.checkStatus !== 'PENDING') {
      throw new MobileApiError('This check has already been decided.', 422)
    }

    const allowedStages = allowedStagesForManager(user.roles)

    if (allowedStages !== null && !allowedStages.includes(check.stage.stageCode)) {
      throw new MobileApiError('Not authorized for this stage.', 403)
    }

    const actor = user.username || user.name || 'manager'
    const now = new Date()
    const hold = await holdService.ofManagerCheck(check.id)

    // A weight held at the weighbridge (over tare): the decision saves it or sends the truck back.
    if (hold) {
      const decided = await holdService
        .decideByManager(hold, decision, actor, notes)
        .catch((error: unknown) => {
          if (error instanceof CustomError)
            throw new MobileApiError(error.message, error.statusCode)

          throw error
        })

      return {
        message: decided.message,
        data: {
          check_id: check.id,
          check_status: decision === 'approve' ? 'APPROVE' : 'REJECT',
          decision,
          regist_status: toTcsStatus(decided.status),
          current_stage_code: decided.stageCode,
        },
      }
    }

    const updatedReg = await stageRepository.runInTransaction(async (tx) => {
      const decided = await managerRepository.decidePendingManagerCheck(
        check.id,
        {
          checkStatus: decision === 'approve' ? 'APPROVE' : 'REJECT',
          checkedAt: now,
          checkedBy: actor,
          ...(notes?.trim()
            ? {
                notes: notes.trim(),
              }
            : {}),
        },
        tx,
      )

      if (!decided) {
        throw new MobileApiError('This check has already been decided.', 422)
      }

      const reg = await stageRepository.findRegistrationWithFlow(check.registrationId, tx)

      if (!reg) {
        throw new MobileApiError('Registration not found.', 404)
      }

      openOrFail(reg.status)

      if (!(await stageRepository.claimRegistration(reg.id, reg.updatedAt, tx))) {
        throw new MobileApiError('Data truk baru saja berubah. Muat ulang lalu coba lagi.', 409)
      }

      if (decision === 'approve') {
        await stageRepository.updateRegistration(reg.id, { status: 'ACTIVE' }, tx)

        const reloaded = await stageRepository.findRegistrationWithFlow(reg.id, tx)

        return progressAfterStageApproval(reloaded ?? reg, check.stage, tx)
      }

      if (decision === 'send_back') {
        await stageRepository.updateRegistration(
          reg.id,
          {
            retryCounter: reg.retryCounter + 1,
            status: 'ACTIVE',
            holdStageCode: null,
          },
          tx,
        )

        return stageRepository.findRegistrationWithFlow(reg.id, tx)
      }

      if (await stageRepository.hasOpenWeighing(reg.id, tx)) {
        return routeRejectedRegistration(reg, tx)
      }

      await stageRepository.updateRegistration(
        reg.id,
        {
          status: 'REJECTED',
          holdStageCode: null,
        },
        tx,
      )

      if (reg.cardNumber) {
        await managerRepository.freeRfidCard(reg.cardNumber, actor, tx)
      }

      return stageRepository.findRegistrationWithFlow(reg.id, tx)
    })

    const currentStage = updatedReg
      ? resolveCurrentStage(updatedReg.flow.stages, updatedReg.stageCode)
      : null

    let message = 'Random check rejected. The registration is rejected.'

    if (decision === 'approve') {
      message = 'Random check approved. The ticket may proceed.'
    } else if (decision === 'send_back') {
      message = 'Sent back to the operator for a corrected submission.'
    }

    await journeyService.record({
      ...decided(
        user,
        check.registrationId,
        {
          kind: check.isRandom ? 'RANDOM_CHECK' : 'TARGETED_CHECK',
          checkId: check.id,
          stageCode: check.stage.stageCode,
          decision,
        },
        notes,
      ),
      fromStageCode: check.registration.stageCode,
    })

    return {
      message,
      data: {
        check_id: check.id,
        check_status: decision === 'approve' ? 'APPROVE' : 'REJECT',
        decision,
        regist_status: updatedReg ? toTcsStatus(updatedReg.status) : 'rejected',
        current_stage_code: currentStage?.stageCode ?? null,
      },
    }
  },

  async cctvOverride(
    user: MobileAuthUser,
    registrationId: string,
    decision: 'approve' | 'reject',
    notes?: string | null,
  ) {
    assertManagerUser(user)
    const reg = await stageRepository.findRegistrationWithFlow(registrationId)

    if (!reg) {
      throw new MobileApiError('Registration not found', 404)
    }

    const currentStage = resolveCurrentStage(reg.flow.stages, reg.stageCode)
    const allowedStages = allowedStagesForManager(user.roles)

    if (
      allowedStages !== null &&
      (!currentStage || !allowedStages.includes(currentStage.stageCode))
    ) {
      throw new MobileApiError('Not authorized for this stage.', 403)
    }

    openOrFail(reg.status)

    // A weight held over a limit was never saved: that decision comes first, not a CCTV one.
    if (await holdRepository.pendingOf(reg.id)) {
      throw new MobileApiError('Berat truk ini masih ditahan; putuskan tahanan itu dulu.', 409)
    }

    // At a weighbridge an approval moves the truck on, so it needs a CCTV failure held at that stage.
    if (decision === 'approve' && ['wb_in', 'wb_out'].includes(currentStage?.stageCode ?? '')) {
      const failed =
        currentStage?.stageCode === 'wb_out'
          ? reg.cctvValidationOut === false
          : reg.cctvValidation === false

      if (!failed || reg.cctvOverrideApproved)
        throw new MobileApiError('Tidak ada hasil CCTV yang menunggu keputusan di tahap ini.', 409)

      // The CCTV result is stored before the weight; without the weight an approval would skip this step.
      if (
        !(await laneRepository.isWeighed(
          reg.id,
          currentStage?.stageCode === 'wb_out' ? 'SECOND' : 'FIRST',
        ))
      )
        throw new MobileApiError('Berat truk ini belum tersimpan; timbang ulang dulu.', 409)
    }

    const manager = user.username || user.name || 'manager'
    const cleanNotes = notes?.trim() || null
    const now = new Date()

    const sendBack = await sendBackAfterEnd(reg.id)
    let isFreed = true

    const resultReg = await stageRepository.runInTransaction(async (tx) => {
      if (!(await stageRepository.claimRegistration(reg.id, reg.updatedAt, tx))) {
        throw new MobileApiError('Data truk baru saja berubah. Muat ulang lalu coba lagi.', 409)
      }

      if (currentStage && ['wb_in', 'wb_out'].includes(currentStage.stageCode)) {
        const gateType = currentStage.stageCode === 'wb_out' ? 'OUT' : 'IN'

        await managerRepository.stampLatestCctvOverride(
          reg.id,
          gateType,
          reg.cycleCount,
          decision,
          manager,
          cleanNotes,
          tx,
        )
      }

      if (decision === 'reject' && (await stageRepository.hasOpenWeighing(reg.id, tx))) {
        await stageRepository.updateRegistration(reg.id, { cctvOverrideNotes: cleanNotes }, tx)

        return routeRejectedRegistration(reg, tx)
      }

      if (decision === 'reject') {
        await stageRepository.updateRegistration(
          reg.id,
          {
            status: 'REJECTED',
            holdStageCode: null,
            cctvOverrideNotes: cleanNotes,
          },
          tx,
        )

        if (reg.cardNumber) {
          await managerRepository.freeRfidCard(reg.cardNumber, manager, tx)
        }

        return stageRepository.findRegistrationWithFlow(reg.id, tx)
      }

      await stageRepository.updateRegistration(
        reg.id,
        {
          cctvOverrideApproved: true,
          cctvOverrideApprovedAt: now,
          cctvOverrideApprovedBy: manager,
          cctvOverrideNotes: cleanNotes,
          cctvFailureSeverity: null,
          ...(reg.status === 'ON_HOLD' ? { status: 'ACTIVE' } : {}),
        },
        tx,
      )

      const fresh = await stageRepository.findRegistrationWithFlow(reg.id, tx)

      if (fresh && currentStage) {
        return progressAfterStageApproval(fresh, currentStage, tx)
      }

      return fresh
    })

    if (currentStage && ['wb_in', 'wb_out'].includes(currentStage.stageCode)) {
      let opened: boolean | null

      try {
        opened = await cctvService.afterDecision(reg.id, currentStage.stageCode, decision)
      } finally {
        isFreed = await laneService.afterCctvDecision(reg.id, decision)
      }

      isFreed &&= opened !== false

      // Without a CCTV hold or camera session its lane or tap may still have the truck on the bridge.
      if (resultReg?.status === 'REJECTED')
        isFreed = (await sendBack('Ditolak manajer.', opened !== null)) && isFreed
    }

    const barrierNote = isFreed ? '' : ` ${BARRIER_CLOSED}`

    if (decision === 'reject') {
      return {
        message: `CCTV Override rejected. The registration is now rejected.${barrierNote}`,
        data: null,
      }
    }

    const nextStage = resultReg
      ? resolveCurrentStage(resultReg.flow.stages, resultReg.stageCode)
      : null

    return {
      message: `CCTV Override approved. The ticket may proceed.${barrierNote}`,
      data: {
        regist_status: resultReg ? toTcsStatus(resultReg.status) : 'active',
        current_stage_code: nextStage?.stageCode ?? null,
      },
    }
  },

  async manualTap(user: MobileAuthUser, registrationId: string, notes: string) {
    assertManagerUser(user)
    const reg = await stageRepository.findRegistrationWithFlow(registrationId)

    if (!reg) {
      throw new MobileApiError('Registration not found', 404)
    }

    openOrFail(reg.status)

    const currentStage = resolveCurrentStage(reg.flow.stages, reg.stageCode)

    if (!currentStage) {
      throw new MobileApiError('This registration has no current stage.', 422)
    }

    const allowedStages = allowedStagesForManager(user.roles)

    if (allowedStages !== null && !allowedStages.includes(currentStage.stageCode)) {
      throw new MobileApiError('Not authorized for this stage.', 403)
    }

    if (
      ['wb_in', 'wb_out'].includes(currentStage.stageCode) ||
      currentStage.stageType === 'weighbridge'
    ) {
      throw new MobileApiError('WB IN / WB OUT taps are done from the WB page.', 422)
    }

    if (currentStage.stageType === 'gate_only') {
      throw new MobileApiError('This stage does not use a station tap.', 422)
    }

    if (!currentStage.requiresTapIn) {
      throw new MobileApiError('This stage does not need a tap.', 422)
    }

    const alreadyTapped = reg.tapRecords.some(
      (t) =>
        t.stageCode === currentStage.stageCode &&
        t.cycleCount === reg.cycleCount &&
        ['IN', 'STATION'].includes(t.tapType),
    )

    if (alreadyTapped) {
      throw new MobileApiError('The truck has already tapped in at this stage.', 422)
    }

    const manager = user.username || user.name || 'manager'
    const now = new Date()

    const tap = await stageRepository.runInTransaction((tx) =>
      managerRepository.createManualTap(
        {
          registrationId: reg.id,
          flowCode: currentStage.flowCode,
          stageCode: currentStage.stageCode,
          cardNumber: reg.cardNumber,
          tappedBy: manager,
          notes: notes.trim(),
          tappedAt: now,
          cycleCount: reg.cycleCount,
          retryCounter: reg.retryCounter,
        },
        tx,
      ),
    )

    return {
      message: `Manual tap in recorded at ${currentStage.name}.`,
      data: {
        tap_id: tap.id,
        stage_code: currentStage.stageCode,
        tapped_at: tap.tappedAt.toISOString(),
        tapped_by: tap.tappedBy,
        tap_source: tap.tapSource,
      },
    }
  },

  async readoptRequests(user: MobileAuthUser, statusParam?: string) {
    assertManagerUser(user)
    const status = (statusParam ?? 'pending').trim().toUpperCase()
    const rows = await managerRepository.findReadoptRequests(status)

    return {
      requests: rows.map((row) => {
        const reg = row.registration
        const current = resolveCurrentStage(reg.flow.stages, reg.stageCode)
        const firstDo = primaryDoOf(reg.dos)

        return {
          request_id: row.id,
          registration_id: row.registrationId,
          wb_ticket_no: row.registrationNumber ?? reg.number,
          plate_number: reg.plateNumber,
          driver_name: reg.driverName ?? '',
          commodity_name: firstDo?.commodityName ?? '',
          current_stage_code: current?.stageCode ?? null,
          current_stage_name: current?.name ?? null,
          requested_by: row.requestedBy,
          requested_at: row.requestedAt.toISOString(),
          reason: row.reason,
          status: row.status,
          changes: safeJsonParse<unknown[]>(row.changes, []),
        }
      }),
    }
  },

  async decideReadoptRequest(
    user: MobileAuthUser,
    requestId: string,
    input: {
      decision: 'approve' | 'reject'
      stage_action?: 'continue' | 'redo' | null
      note?: string | null
    },
  ) {
    assertManagerUser(user)
    const row = await managerRepository.findReadoptRequestById(requestId)

    if (!row) {
      throw new MobileApiError('Readopt request not found', 404)
    }

    if (row.status !== 'PENDING') {
      throw new MobileApiError('Pengajuan ini sudah diputuskan.', 422)
    }

    const reg = row.registration
    const firstDo = primaryDoOf(reg.dos)
    const currentStage = resolveCurrentStage(reg.flow.stages, reg.stageCode)
    const allowedStages = allowedStagesForManager(user.roles)

    if (allowedStages !== null && currentStage && !allowedStages.includes(currentStage.stageCode)) {
      throw new MobileApiError('Not authorized for this stage.', 403)
    }

    const manager = user.username || user.name || 'manager'
    const now = new Date()

    if (input.decision === 'reject') {
      await managerRepository.updateReadoptRequest(row.id, {
        status: 'REJECTED',
        decidedBy: manager,
        decidedAt: now,
        decisionNote: input.note ?? null,
      })

      return {
        message: 'Pengajuan readopt ditolak.',
        data: {
          request_id: row.id,
          status: 'REJECTED',
          registration: {
            registration_id: reg.id,
            commodity_name: firstDo?.commodityName ?? '',
            current_stage_code: currentStage?.stageCode ?? null,
            current_stage_name: currentStage?.name ?? null,
          },
        },
      }
    }

    if (reg.status === 'REJECTED' || reg.status === 'CANCELLED') {
      throw new MobileApiError(
        'Kendaraan ini sudah dibatalkan atau ditolak — pengajuan readopt tidak bisa disetujui.',
        422,
      )
    }

    const txCode = firstDo?.transactionCode ?? reg.flowCode

    const targetFlow =
      (row.toFlowCode ? await managerRepository.findFlowWithStages(row.toFlowCode) : null) ??
      (row.toCommodityCode
        ? await managerRepository.findFlowByCommodityCode(row.toCommodityCode, txCode)
        : null)

    const resolvedFlow = targetFlow ?? (await managerRepository.findFlowWithStages(reg.flowCode))

    if (!resolvedFlow) {
      throw new MobileApiError('Flow tujuan tidak ditemukan.', 422)
    }

    let nextStage = currentStage

    if (input.stage_action === 'redo') {
      nextStage =
        resolvedFlow.stages.find((s) => s.stageCode !== 'regist_in' && s.stageCode !== 'wb_in') ??
        resolvedFlow.stages[0] ??
        null
    } else if (currentStage) {
      nextStage =
        resolvedFlow.stages.find((s) => s.stageCode === currentStage.stageCode) ??
        resolvedFlow.stages[0] ??
        null
    }

    if (!nextStage) {
      throw new MobileApiError('Tahap flow tujuan tidak ditemukan.', 422)
    }

    const nextCommodityCode = row.toCommodityCode ?? firstDo?.commodityCode ?? null

    await stageRepository.runInTransaction(async (tx) => {
      if (!(await stageRepository.claimRegistration(reg.id, reg.updatedAt, tx))) {
        throw new MobileApiError('Data truk baru saja berubah. Muat ulang lalu coba lagi.', 409)
      }

      await stageRepository.updateRegistration(
        reg.id,
        {
          flowCode: resolvedFlow.code,
          stageCode: nextStage.stageCode,
          status: 'ACTIVE',
          holdStageCode: null,
          revisedById: user.id,
          revisedAt: now,
        },
        tx,
      )

      await managerRepository.updateReadoptRequest(
        row.id,
        {
          status: 'APPLIED',
          stageAction: input.stage_action ?? null,
          toFlowCode: resolvedFlow.code,
          toStageCode: nextStage.stageCode,
          toStageIndex: nextStage.stepOrder,
          toCommodityCode: nextCommodityCode,
          decidedBy: manager,
          decidedAt: now,
          decisionNote: input.note ?? null,
        },
        tx,
      )
    })

    return {
      message: 'Readopt disetujui dan diterapkan.',
      data: {
        request_id: row.id,
        status: 'APPLIED',
        registration: {
          registration_id: reg.id,
          commodity_name: firstDo?.commodityName ?? nextCommodityCode ?? '',
          current_stage_code: nextStage.stageCode,
          current_stage_name: nextStage.name,
        },
      },
    }
  },

  async cancelRequests(user: MobileAuthUser, statusParam?: string) {
    assertManagerUser(user)
    const status = (statusParam ?? 'pending').trim().toUpperCase()
    const rows = await managerRepository.findCancelRequests(status)

    return {
      requests: rows.map((row) => {
        const reg = row.registration
        const current = resolveCurrentStage(reg.flow.stages, reg.stageCode)
        const firstDo = primaryDoOf(reg.dos)

        return {
          request_id: row.id,
          registration_id: row.registrationId,
          wb_ticket_no: row.registrationNumber ?? reg.number,
          plate_number: reg.plateNumber,
          driver_name: reg.driverName ?? '',
          commodity_name: firstDo?.commodityName ?? '',
          card_no: reg.cardNumber,
          regist_status: toTcsStatus(reg.status),
          current_stage_code: current?.stageCode ?? null,
          current_stage_name: current?.name ?? null,
          requested_by: row.requestedBy,
          requested_at: row.requestedAt.toISOString(),
          reason: row.reason,
          status: row.status,
          decided_by: row.decidedBy,
          decided_at: row.decidedAt ? row.decidedAt.toISOString() : null,
          decision_note: row.decisionNote,
        }
      }),
    }
  },

  async decideCancelRequest(
    user: MobileAuthUser,
    requestId: string,
    decision: 'approve' | 'reject',
    note?: string | null,
  ) {
    assertManagerUser(user)
    const row = await managerRepository.findCancelRequestById(requestId)

    if (!row) {
      throw new MobileApiError('Cancel request not found', 404)
    }

    if (row.status !== 'PENDING') {
      throw new MobileApiError('Pengajuan ini sudah diputuskan.', 422)
    }

    const reg = row.registration
    const currentStage = resolveCurrentStage(reg.flow.stages, reg.stageCode)
    const allowedStages = allowedStagesForManager(user.roles)

    if (allowedStages !== null && currentStage && !allowedStages.includes(currentStage.stageCode)) {
      throw new MobileApiError('Not authorized for this stage.', 403)
    }

    const manager = user.username || user.name || 'manager'
    const now = new Date()

    if (decision === 'reject') {
      await managerRepository.updateCancelRequest(row.id, {
        status: 'REJECTED',
        decidedBy: manager,
        decidedAt: now,
        decisionNote: note ?? null,
      })

      return {
        message: 'Pengajuan pembatalan ditolak.',
        data: {
          request_id: row.id,
          status: 'REJECTED',
          regist_status: toTcsStatus(reg.status),
        },
      }
    }

    if (TERMINAL_STATUSES.includes(reg.status as (typeof TERMINAL_STATUSES)[number])) {
      throw new MobileApiError(
        'Kendaraan ini sudah selesai, ditolak, atau dibatalkan — pembatalan tidak bisa disetujui. Tolak pengajuan ini.',
        422,
      )
    }

    const sendBack = await sendBackAfterEnd(reg.id)

    await stageRepository.runInTransaction(async (tx) => {
      if (!(await stageRepository.claimRegistration(reg.id, reg.updatedAt, tx))) {
        throw new MobileApiError('Data truk baru saja berubah. Muat ulang lalu coba lagi.', 409)
      }

      await managerRepository.updateCancelRequest(
        row.id,
        {
          status: 'APPLIED',
          decidedBy: manager,
          decidedAt: now,
          decisionNote: note ?? null,
          fromStatus: reg.status,
          fromStageCode: currentStage?.stageCode ?? null,
          cardNumber: reg.cardNumber,
        },
        tx,
      )

      if (reg.cardNumber) {
        const other = await managerRepository.findActiveOtherRegistrationWithCard(
          reg.cardNumber,
          reg.id,
          tx,
        )

        if (!other) {
          await managerRepository.freeRfidCard(reg.cardNumber, manager, tx)
        }
      }

      await stageRepository.cancelOpenWeighing(reg.id, tx)

      await holdRepository.closeDecisions(tx, reg.id, {
        via: 'MANAGER',
        by: manager,
        reason: note?.trim() || row.reason,
        at: now,
      })

      await stageRepository.updateRegistration(
        reg.id,
        {
          status: 'CANCELLED',
          cancelledAt: now,
          cancelledBy: {
            connect: { id: user.id },
          },
          cancelReason: note?.trim() || row.reason,
        },
        tx,
      )
    })

    const isFreed = await sendBack('Truk dibatalkan manajer.')

    return {
      message: isFreed
        ? 'Registrasi dibatalkan.'
        : 'Registrasi dibatalkan. Timbangan belum bebas: cek apakah truk masih di atasnya dan buka palang di belakangnya.',
      data: {
        request_id: row.id,
        status: 'APPLIED',
        regist_status: 'cancelled',
      },
    }
  },

  async bypassCardUsage(user: MobileAuthUser, query: { date_from?: string; date_to?: string }) {
    assertManagerUser(user)
    const start = query.date_from ? wibDayRangeUtc(query.date_from).start : undefined

    const end = query.date_to
      ? wibDayRangeUtc(query.date_to).end
      : query.date_from
        ? wibDayRangeUtc(query.date_from).end
        : undefined

    const [cards, taps] = await managerRepository.findBypassCardUsage(start, end)

    return {
      cards: cards.map((card) => ({
        card_no: card.cardNumber,
        taps: taps
          .filter((t) => t.cardNumber === card.cardNumber)
          .map((t) => ({
            tapped_at: t.tappedAt.toISOString(),
            wb_usage: t.wbUsage,
            wb_side: t.wbSide,
            controller_ip: t.controllerIp,
            result: t.result,
          })),
      })),
    }
  },

  async registerFcmToken(user: MobileAuthUser, input: { device_token: string; platform?: string }) {
    assertManagerUser(user)
    await managerRepository.upsertFcmToken(user.id, input.device_token, input.platform)
  },

  async buildReport(
    user: MobileAuthUser,
    query: { date_from?: string; date_to?: string; commodity?: string; cutoff_hour?: number },
  ) {
    assertManagerUser(user)
    const window = millReportRangeUtc(query.date_from, query.date_to, query.cutoff_hour)

    const [records, [tanks]] = await Promise.all([
      managerRepository.findReportRegistrations(window.start, window.end),
      managerRepository.findAllTanksAndHoles(),
    ])

    const tankNoById = new Map(tanks.map((t) => [t.id, t.tankNo]))

    const rows = records.map((reg, index) => {
      const wt = reg.weighing
      const firstDo = primaryDoOf(reg.dos)

      const weightIn = decimalToNumber(wt?.firstWeightKg)
      const weightOut = decimalToNumber(wt?.secondWeightKg)

      const net =
        decimalToNumber(wt?.netKg) ??
        (weightIn !== null && weightOut !== null ? Math.abs(weightIn - weightOut) : null)

      const stageTimes: Record<string, string> = {
        inspection: '',
        loading: '',
        sampling: '',
        lab: '',
        unloading: '',
      }

      for (const code of Object.keys(stageTimes)) {
        const tap = reg.tapRecords
          .filter(
            (t) =>
              t.stage.stageCode === code &&
              t.stage.requiresTapIn &&
              t.cycleCount === reg.cycleCount &&
              t.retryCounter === reg.retryCounter,
          )
          .sort((a, b) => b.tappedAt.getTime() - a.tappedAt.getTime())[0]

        if (tap) {
          stageTimes[code] = toWibDateTimeString(tap.tappedAt)
          continue
        }

        const sub = reg.submissions
          .filter(
            (s) =>
              s.stage.stageCode === code &&
              s.cycleCount === reg.cycleCount &&
              s.retryCounter === reg.retryCounter,
          )
          .sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime())[0]

        if (sub) {
          stageTimes[code] = toWibDateTimeString(sub.submittedAt)
        }
      }

      const flags = computeAttentionFlags(reg, null)
      let cctvStatus = 'N/A'

      if (reg.cctvOverrideApproved) {
        cctvStatus = 'Overridden'
      } else if (flags.cctv_failed) {
        cctvStatus = 'Invalid'
      } else if (reg.cctvValidation === true || reg.cctvValidationOut === true) {
        cctvStatus = 'Valid'
      }

      const isTerminal = TERMINAL_STATUSES.includes(
        reg.status as (typeof TERMINAL_STATUSES)[number],
      )

      const commCode = (firstDo?.commodityCode ?? '').toUpperCase()
      const commName = firstDo?.commodityName ?? commCode
      const txCode = firstDo?.transactionCode ?? ''
      const tcsStatus = toTcsStatus(reg.status)

      const doNumbersJoined =
        reg.dos
          .map((d) => d.doNumber)
          .filter(Boolean)
          .join(', ') ||
        reg.deliveryNote ||
        ''

      return {
        no: index + 1,
        registration_id: reg.id,
        wb_ticket_no: reg.number,
        plate_number: reg.plateNumber,
        driver_name: reg.driverName ?? '',
        commodity_code: commCode,
        commodity_name: commName,
        transaction_type: txCode,
        transaction_label: TRANSACTION_TYPE_LABELS[txCode] ?? txCode,
        transporter_name: reg.transporterName ?? '',
        vendor_name: firstDo?.relationName ?? '',
        do_numbers: doNumbersJoined,
        weight_in: weightIn,
        weight_in_time: toWibDateTimeString(wt?.firstWeighedAt),
        inspection_time: stageTimes.inspection,
        loading_time: stageTimes.loading,
        sampling_time: stageTimes.sampling,
        lab_time: stageTimes.lab,
        unloading_time: stageTimes.unloading,
        weight_out: weightOut,
        weight_out_time: toWibDateTimeString(wt?.secondWeighedAt),
        net_weight: net,
        regist_status: tcsStatus,
        status_label: tcsStatus.replace(/_/g, ' '),
        cctv_status: cctvStatus,
        override_by: reg.cctvOverrideApprovedBy ?? '',
        created_at: toWibDateTimeString(reg.registeredAt),
        completed_at: isTerminal ? toWibDateTimeString(reg.updatedAt) : '',
      }
    })

    const byCommodity = new Map<
      string,
      { commodity_code: string; commodity_name: string; count: number; net_weight: number }
    >()

    let totalNet = 0

    for (const row of rows) {
      const code = row.commodity_code || 'UNKNOWN'

      const entry = byCommodity.get(code) ?? {
        commodity_code: code,
        commodity_name: row.commodity_name || code,
        count: 0,
        net_weight: 0,
      }

      entry.count++
      const netNum = typeof row.net_weight === 'number' ? row.net_weight : 0

      entry.net_weight += netNum
      totalNet += netNum
      byCommodity.set(code, entry)
    }

    const tankSource = query.commodity
      ? records.filter(
          (r) =>
            primaryDoOf(r.dos)?.commodityCode?.toUpperCase() === query.commodity!.toUpperCase(),
        )
      : records

    return {
      date_from: window.dateFrom,
      date_to: window.dateTo,
      cutoff_hour: query.cutoff_hour ?? reportDayStart().hour,
      summary: {
        total_tickets: records.length,
        completed_count: records.filter((r) => r.status === 'COMPLETED').length,
        active_count: records.filter(
          (r) => isRegistrationActive(r.status) || r.status === 'RANDOM_CHECK',
        ).length,
        on_hold_count: records.filter((r) => r.status === 'ON_HOLD').length,
        rejected_count: records.filter((r) => r.status === 'REJECTED' || r.status === 'CANCELLED')
          .length,
        attention_count: records.filter((r) => computeAttentionFlags(r, null).cctv_failed).length,
        total_net_weight: Math.round(totalNet * 100) / 100,
        by_commodity: [...byCommodity.values()],
        hold_events_count: records.reduce(
          (sum, r) => sum + r.submissions.filter((s) => s.status === 'hold').length,
          0,
        ),
      },
      rows,
      truncated: records.length >= 5000,
      tank_tonnage: computeTankTonnageRows(tankSource, tankNoById),
    }
  },

  async exportReportWorkbook(
    user: MobileAuthUser,
    query: { date_from?: string; date_to?: string; commodity?: string; cutoff_hour?: number },
  ): Promise<{ filename: string; bytes: Buffer }> {
    const report = await this.buildReport(user, query)
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('Tickets')

    sheet.columns = [
      {
        header: 'No',
        key: 'no',
        width: 6,
      },
      {
        header: 'Ticket No',
        key: 'wb_ticket_no',
        width: 18,
      },
      {
        header: 'Plate Number',
        key: 'plate_number',
        width: 16,
      },
      {
        header: 'Driver',
        key: 'driver_name',
        width: 20,
      },
      {
        header: 'Commodity',
        key: 'commodity_name',
        width: 18,
      },
      {
        header: 'Transaction',
        key: 'transaction_label',
        width: 22,
      },
      {
        header: 'Vendor',
        key: 'vendor_name',
        width: 22,
      },
      {
        header: 'No DO',
        key: 'do_numbers',
        width: 24,
      },
      {
        header: 'Entry Time',
        key: 'created_at',
        width: 18,
      },
      {
        header: 'Weight In (kg)',
        key: 'weight_in',
        width: 15,
      },
      {
        header: 'Weight Out (kg)',
        key: 'weight_out',
        width: 15,
      },
      {
        header: 'Net Weight (kg)',
        key: 'net_weight',
        width: 15,
      },
      {
        header: 'Status',
        key: 'status_label',
        width: 14,
      },
      {
        header: 'CCTV Status',
        key: 'cctv_status',
        width: 14,
      },
    ]

    for (const row of report.rows) {
      sheet.addRow(row)
    }

    const buffer = await workbook.xlsx.writeBuffer()

    return {
      filename: `KPN-AWB-Report-${report.date_from}_to_${report.date_to}.xlsx`,
      bytes: Buffer.from(buffer),
    }
  },
}

const BARRIER_CLOSED =
  'The barrier did not open: check whether the truck is still on the weighbridge and open it by hand.'

/** An ended trip takes no more decisions: its card may already be with another truck. */
function openOrFail(status: string) {
  if (TERMINAL_STATUSES.includes(status as (typeof TERMINAL_STATUSES)[number])) {
    throw new MobileApiError('This registration is already closed.', 422)
  }
}

export default {
  ...service,
  cctvOverride(...args: Parameters<typeof service.cctvOverride>) {
    const [user, registrationId, decision, notes] = args

    return journeyService.around(
      decided(
        user,
        registrationId,
        {
          kind: 'CCTV_OVERRIDE',
          decision,
        },
        notes,
      ),
      () => service.cctvOverride(...args),
    )
  },
  manualTap(...args: Parameters<typeof service.manualTap>) {
    const [user, registrationId, notes] = args

    return journeyService.around(decided(user, registrationId, { kind: 'MANUAL_TAP' }, notes), () =>
      service.manualTap(...args),
    )
  },
  async decideReadoptRequest(...args: Parameters<typeof service.decideReadoptRequest>) {
    const [user, requestId, input] = args
    const row = await managerRepository.findReadoptRequestById(requestId)

    if (!row) return service.decideReadoptRequest(...args)

    return journeyService.around(
      decided(
        user,
        row.registrationId,
        {
          kind: 'READOPT',
          requestId,
          decision: input.decision,
          stageAction: input.stage_action ?? null,
        },
        input.note,
      ),
      () => service.decideReadoptRequest(...args),
    )
  },
  async decideCancelRequest(...args: Parameters<typeof service.decideCancelRequest>) {
    const [user, requestId, decision, note] = args
    const row = await managerRepository.findCancelRequestById(requestId)

    if (!row) return service.decideCancelRequest(...args)

    return journeyService.around(
      decided(
        user,
        row.registrationId,
        {
          kind: 'CANCEL',
          requestId,
          decision,
        },
        note,
      ),
      () => service.decideCancelRequest(...args),
    )
  },
}
