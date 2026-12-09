import {
  canUserAccessStationCommodity,
  decimalToNumber,
  parseStageConfig,
  presentTcsRegistStatus,
  primaryDoOf,
  resolvePivotStepOrder,
  skippedStageCodesFromFlags,
  stageCodesForStation,
} from '../../lib/flow-helpers'
import { MobileApiError, wibDayRangeUtc } from '../../lib/mobile-response'
import { computeTankTonnageRows } from '../../lib/tank-tonnage'
import stationRepository from './station.repository'
import type { MobileAuthUser } from '../../types/tcs'

const TANK_TONNAGE_MAX_DAYS = 366

export default {
  async listVehicles(
    user: MobileAuthUser,
    stationCode: string,
    commodityCode: string,
    showCompleted: boolean,
  ) {
    if (!canUserAccessStationCommodity(user.roles, stationCode, commodityCode)) {
      throw new MobileApiError('Access denied for this station and commodity.', 403)
    }

    const stageCodes = stageCodesForStation(stationCode)
    const stages = await stationRepository.findActiveStagesForStation(stageCodes)

    if (stages.length === 0) {
      return {
        message: 'No stage found',
        data: [],
      }
    }

    const stageByFlow = new Map<string, (typeof stages)[number]>()
    const groupStageCodesByFlow = new Map<string, string[]>()

    for (const stage of stages) {
      if (!stageByFlow.has(stage.flowCode)) {
        stageByFlow.set(stage.flowCode, stage)
        const pivot = resolvePivotStepOrder(stage.flow.stages, stage)

        const groupCodes = stage.flow.stages
          .filter(
            (s) =>
              s.stepOrder === pivot ||
              (stage.parallelGroup !== null && s.parallelGroup === stage.parallelGroup),
          )
          .map((s) => s.stageCode)

        groupStageCodesByFlow.set(
          stage.flowCode,
          groupCodes.length ? groupCodes : [stage.stageCode],
        )
      }
    }

    const { start: rangeStart, end: rangeEnd } = wibDayRangeUtc()
    const matchedStageCodes = [...new Set([...stageByFlow.values()].map((s) => s.stageCode))]

    const registrations = showCompleted
      ? await stationRepository.findCompletedRegistrationsForStages(
          matchedStageCodes,
          commodityCode,
          rangeStart,
          rangeEnd,
        )
      : await stationRepository.findActiveRegistrationsAtPivots(
          [...groupStageCodesByFlow.entries()].map(([flowCode, codes]) => ({
            flowCode,
            stageCodes: codes,
          })),
          commodityCode,
          stationCode === 'wb_out' ? ['ACTIVE', 'ON_HOLD', 'REJECTED'] : ['ACTIVE', 'ON_HOLD'],
        )

    const vehicles = registrations
      .filter((reg) => {
        const stage = stageByFlow.get(reg.flowCode)

        if (!stage) {
          return false
        }

        const skipped = skippedStageCodesFromFlags(reg.stageFlags)

        if (stage.isOptional && skipped.includes(stage.stageCode)) {
          return false
        }

        if (showCompleted) {
          const decidedHold = reg.labHoldDecisions.some(
            (d) =>
              d.flowCode === reg.flowCode &&
              d.stageCode === stage.stageCode &&
              d.decidedAt >= rangeStart &&
              d.decidedAt <= rangeEnd,
          )

          const approvedToday = reg.submissions.some(
            (s) =>
              s.flowCode === reg.flowCode &&
              s.stageCode === stage.stageCode &&
              s.status === 'approved' &&
              s.submittedAt >= rangeStart &&
              s.submittedAt <= rangeEnd,
          )

          return decidedHold || approvedToday
        }

        const alreadyApprovedAttempt = reg.submissions.some(
          (s) =>
            s.flowCode === reg.flowCode &&
            s.stageCode === stage.stageCode &&
            s.cycleCount === reg.cycleCount &&
            s.retryCounter === reg.retryCounter &&
            s.status === 'approved',
        )

        return !alreadyApprovedAttempt
      })
      .map((reg) => {
        const stage = stageByFlow.get(reg.flowCode)!
        const stageConfig = parseStageConfig(stage.config)
        const primaryDo = primaryDoOf(reg.dos)

        const hasTappedIn = !stage.requiresTapIn
          ? true
          : reg.tapRecords.some(
              (t) =>
                t.flowCode === reg.flowCode &&
                t.stageCode === stage.stageCode &&
                t.cycleCount === reg.cycleCount,
            )

        const attemptSubmissions = reg.submissions.filter(
          (s) =>
            s.flowCode === reg.flowCode &&
            s.stageCode === stage.stageCode &&
            s.cycleCount === reg.cycleCount &&
            s.retryCounter === reg.retryCounter,
        )

        const latestStatus = attemptSubmissions[0]?.status ?? null

        const latestHoldOrReject = reg.submissions.find(
          (s) => s.status === 'hold' || s.status === 'rejected',
        )

        let stageStartedAt: string | null = null
        let stageFinishedAt: string | null = null

        if (stageConfig.two_step) {
          const started = attemptSubmissions.find((s) => s.status === 'started')
          const finished = attemptSubmissions.find((s) => s.status === 'approved')

          stageStartedAt = started ? started.submittedAt.toISOString() : null
          stageFinishedAt = finished ? finished.submittedAt.toISOString() : null
        }

        const latestDecision =
          stage.stageCode === 'lab'
            ? (reg.labHoldDecisions.find(
                (d) =>
                  d.flowCode === reg.flowCode &&
                  d.stageCode === stage.stageCode &&
                  d.cycleCount === reg.cycleCount,
              ) ?? null)
            : null

        return {
          registration_id: reg.id,
          wb_ticket_no: reg.number,
          plate_number: reg.plateNumber,
          driver_name: reg.driverName ?? '',
          transaction_type: primaryDo?.transactionCode ?? '',
          commodity_code: (primaryDo?.commodityCode ?? commodityCode).toUpperCase(),
          commodity_name: primaryDo?.commodityName ?? '',
          vendor_code: primaryDo?.relationCode ?? null,
          vendor_name: primaryDo?.relationName ?? null,
          kebun_asal: primaryDo?.estate ?? null,
          transporter_name: reg.transporterName,
          regist_status: presentTcsRegistStatus(reg.status, reg.stageCode),
          current_stage_index: stage.stepOrder,
          has_tapped_in: hasTappedIn,
          is_tappable: !stage.requiresTapIn || hasTappedIn,
          stage_code: stage.stageCode,
          stage_name: stage.name,
          last_submission_status: latestStatus,
          hold_remarks: latestHoldOrReject?.remarks ?? null,
          hold_stage_name: latestHoldOrReject?.stage?.name ?? null,
          retry_counter: reg.retryCounter,
          created_at: reg.registeredAt.toISOString(),
          stage_started_at: stageStartedAt,
          stage_finished_at: stageFinishedAt,
          lab_hold_decision: latestDecision
            ? {
                decision_id: latestDecision.id,
                decision: latestDecision.decision,
                spec_status: latestDecision.specStatus,
                random_check: latestDecision.randomCheck,
                decided_by: latestDecision.decidedBy,
                decided_role: latestDecision.decidedRole,
                decided_via: latestDecision.decidedVia,
                decided_at: latestDecision.decidedAt.toISOString(),
                note: latestDecision.note,
                ba_number: latestDecision.baNumber,
                held_by: latestDecision.heldBy,
                held_at: latestDecision.heldAt ? latestDecision.heldAt.toISOString() : null,
              }
            : null,
        }
      })

    return {
      message: `Vehicles ready for ${stationCode}`,
      data: vehicles,
    }
  },

  async getConfig(
    user: MobileAuthUser,
    stationCode: string,
    commodityCode: string,
    registrationId?: string,
  ) {
    if (!canUserAccessStationCommodity(user.roles, stationCode, commodityCode)) {
      throw new MobileApiError('Access denied for this station and commodity.', 403)
    }

    const stageCodes = stageCodesForStation(stationCode)

    const stage = registrationId
      ? await (async () => {
          const registration = await stationRepository.findRegistrationWithFlow(registrationId)

          if (!registration) {
            throw new MobileApiError('Registration not found', 404)
          }

          return registration.flow.stages.find((s) => stageCodes.includes(s.stageCode)) ?? null
        })()
      : ((await stationRepository.findActiveStagesForStation(stageCodes))[0] ?? null)

    if (!stage) {
      throw new MobileApiError('Stage not found', 404)
    }

    const stageConfig = parseStageConfig(stage.config)
    const fields = stageConfig.fields ?? []
    const sources = new Set(fields.map((f) => f.source).filter(Boolean))
    const referenceData: Record<string, unknown> = {}

    if (sources.has('tanks')) {
      const tanks = await stationRepository.findActiveTanks()

      referenceData.tanks = tanks.map((t) => ({
        tank_id: t.id,
        tank_no: t.tankNo,
      }))
    }

    if (sources.has('holes')) {
      const holes = await stationRepository.findActiveHoles()

      referenceData.holes = holes.map((h) => ({
        hole_id: h.id,
        hole_no: h.holeNo,
        tank_id: h.tankId,
      }))
    }

    return {
      station_code: stationCode,
      stage_name: stage.name,
      requires_tap_in: stage.requiresTapIn,
      can_hold: stage.canHold,
      can_reject: stage.canReject,
      requires_photos: Boolean(stageConfig.requires_photos ?? false),
      min_photos: Number(stageConfig.min_photos ?? 0),
      max_photos: Number(stageConfig.max_photos ?? 0),
      photo_labels: stageConfig.photo_labels ?? [],
      fields,
      two_step: Boolean(stageConfig.two_step ?? false),
      reference_data: referenceData,
    }
  },

  async getTankTonnage(
    user: MobileAuthUser,
    stationCode: string,
    query: { commodity: string; date?: string; from?: string; to?: string },
  ) {
    const codes = stageCodesForStation(stationCode)

    if (!codes.some((c) => c === 'loading' || c === 'unloading')) {
      throw new MobileApiError('Tonnage per tank is only kept for loading and unloading.', 422)
    }

    if (!canUserAccessStationCommodity(user.roles, stationCode, query.commodity)) {
      throw new MobileApiError('Access denied for this station and commodity.', 403)
    }

    const fromParam = query.from ?? query.date
    const toParam = query.to ?? fromParam
    let fromDay = wibDayRangeUtc(fromParam)
    let toDay = wibDayRangeUtc(toParam)

    if (toDay.start < fromDay.start) {
      const tmp = fromDay

      fromDay = toDay
      toDay = tmp
    }

    const daySpan = Math.round(
      (toDay.start.getTime() - fromDay.start.getTime()) / (24 * 60 * 60 * 1000),
    )

    if (daySpan > TANK_TONNAGE_MAX_DAYS) {
      throw new MobileApiError(`Range is limited to ${TANK_TONNAGE_MAX_DAYS} days.`, 422)
    }

    const [registrations, allTanks] = await Promise.all([
      stationRepository.findRegistrationsForTankTonnage(query.commodity, fromDay.start, toDay.end),
      stationRepository.findAllTanks(),
    ])

    const tankNoById = new Map(allTanks.map((t) => [t.id, t.tankNo]))
    const rows = computeTankTonnageRows(registrations, tankNoById)

    return {
      date: fromDay.date,
      from: fromDay.date,
      to: toDay.date,
      commodity: query.commodity.toUpperCase(),
      tanks: rows,
      totals: {
        unloading_kg: rows.reduce((sum, r) => sum + r.unloading_kg, 0),
        loading_kg: rows.reduce((sum, r) => sum + r.loading_kg, 0),
        unloading_trucks: rows.reduce((sum, r) => sum + r.unloading_trucks, 0),
        loading_trucks: rows.reduce((sum, r) => sum + r.loading_trucks, 0),
        trucks_without_weight: rows.reduce((sum, r) => sum + r.trucks_without_weight, 0),
      },
    }
  },

  async getSupplierInfo(
    user: MobileAuthUser,
    stationCode: string,
    commodityCode: string,
    ticket: string,
  ) {
    if (stationCode !== 'sampling' && stationCode !== 'lab') {
      throw new MobileApiError('Supplier info is only shown at sampling and lab.', 422)
    }

    if (!canUserAccessStationCommodity(user.roles, stationCode, commodityCode)) {
      throw new MobileApiError('Access denied for this station and commodity.', 403)
    }

    const registration = await stationRepository.findTicketForSupplierInfo(ticket, commodityCode)

    if (!registration) {
      throw new MobileApiError('Ticket not found for this commodity.', 404)
    }

    const primaryDo = primaryDoOf(registration.dos)

    const labStage = registration.flow.stages.find((s) => s.stageCode === 'lab')
    const labConfig = parseStageConfig(labStage?.config)
    const wantedQuality = labConfig.supplier_quality ?? []

    const qualityMap = new Map(
      (primaryDo?.qualities ?? []).map((q) => [q.code.trim().toUpperCase(), q]),
    )

    const quality = wantedQuality.map((item) => {
      const codeUpper = item.code.trim().toUpperCase()
      const matched = qualityMap.get(codeUpper)
      const rawVal = decimalToNumber(matched?.estateValue)

      const numeric =
        typeof rawVal === 'number' && rawVal !== 0 ? Math.round(rawVal * 1000) / 1000 : null

      return {
        code: item.code,
        label: item.label ?? item.code,
        name: matched?.name ?? null,
        value: numeric,
      }
    })

    const estateWeight =
      decimalToNumber(registration.otherPartyNet) ?? decimalToNumber(primaryDo?.otherPartyNet)

    return {
      do_no:
        registration.deliveryNote ||
        registration.dos
          .map((d) => d.doNumber)
          .filter(Boolean)
          .join(', ') ||
        null,
      contract_no: primaryDo?.contractNumber || null,
      tonnage_kg: estateWeight && estateWeight > 0 ? estateWeight : null,
      quality,
    }
  },
}
