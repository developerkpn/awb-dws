import {
  isRegistrationActive,
  isRegistrationInFlight,
  MERGED_STATION_CODES,
  resolvePivotStepOrder,
  skippedStageCodesFromFlags,
} from '../../lib/flow-helpers'
import { safeJsonParse, wibDayRangeUtc } from '../../lib/mobile-response'
import dashboardRepository from './dashboard.repository'
import type { MobileAuthUser, StationTileRejectedItem } from '../../types/tcs'

const STATIONS = ['sampling', 'lab', 'loading', 'inspection'] as const

const STATION_ROLES: Record<string, string[]> = {
  sampling: ['sampling_operator', 'sample_operator'],
  lab: ['lab_operator'],
  loading: ['loading_operator'],
  inspection: ['sampling_operator', 'sample_operator'],
}

const STATION_LABELS: Record<string, string> = {
  sampling: 'Sampling',
  lab: 'Lab',
  loading: 'Loading / Unloading',
  inspection: 'Inspection',
}

function userCanAccessStationForCommodity(
  roles: string[],
  genericRoles: string[],
  commodityCode: string,
): boolean {
  if (genericRoles.some((role) => roles.includes(role))) {
    return true
  }

  const lower = commodityCode.toLowerCase()
  const upper = commodityCode.toUpperCase()

  return genericRoles.some(
    (role) => roles.includes(`${role}_${lower}`) || roles.includes(`${role}_${upper}`),
  )
}

export default {
  async getStations(
    user: MobileAuthUser,
    query: { date?: string; date_from?: string; date_to?: string },
  ) {
    const dateFromParam = query.date_from ?? query.date
    const dateToParam = query.date_to ?? query.date
    const startDay = wibDayRangeUtc(dateFromParam)
    const endDay = wibDayRangeUtc(dateToParam ?? dateFromParam)
    const rangeStart = startDay.start
    const rangeEnd = endDay.end

    const commodities = await dashboardRepository.findActiveCommodities()

    const combos: Array<{
      station: string
      commodityCode: string
      commodityId: string
      commodityName: string
    }> = []

    for (const station of STATIONS) {
      const genericRoles = STATION_ROLES[station] ?? []

      for (const commodity of commodities) {
        if (userCanAccessStationForCommodity(user.roles, genericRoles, commodity.code)) {
          combos.push({
            station,
            commodityCode: commodity.code,
            commodityId: commodity.id,
            commodityName: commodity.name,
          })
        }
      }
    }

    const items = []

    for (const combo of combos) {
      const flows = await dashboardRepository.findActiveFlowsForCommodity(combo.commodityId)
      const candidateCodes = MERGED_STATION_CODES[combo.station] ?? [combo.station]

      const stageTargets = new Map<
        string,
        {
          stageId: string | null
          stageCode: string | null
          pivot: number | null
        }
      >()

      const stageIds: string[] = []

      for (const flow of flows) {
        const matchedStage =
          flow.stages.find((stage) => candidateCodes.includes(stage.stageCode)) ?? null

        const pivot = matchedStage ? resolvePivotStepOrder(flow.stages, matchedStage) : null

        stageTargets.set(flow.id, {
          stageId: matchedStage?.id ?? null,
          stageCode: matchedStage?.stageCode ?? null,
          pivot,
        })

        if (matchedStage) {
          stageIds.push(matchedStage.id)
        }
      }

      const flowIds = [...stageTargets.keys()]

      const [registrations, carryOver] = await Promise.all([
        dashboardRepository.findRegistrationsForFlowsInRange(flowIds, rangeStart, rangeEnd),
        dashboardRepository.countCarryOverRegistrations(flowIds, stageIds, rangeStart, rangeEnd),
      ])

      let totalVehicles = 0
      let waitingAction = 0
      let completedAction = 0

      const buckets = {
        cancelled: 0,
        rejected_here: 0,
        rejected_upstream: 0,
        skipped: 0,
        waiting: 0,
        completed: 0,
        not_arrived: 0,
        other: 0,
      }

      const rejectedItems: StationTileRejectedItem[] = []

      for (const reg of registrations) {
        const target = stageTargets.get(reg.flowId) ?? {
          stageId: null,
          stageCode: null,
          pivot: null,
        }

        const here = target.stageId
          ? reg.submissions.filter((sub) => sub.stageId === target.stageId)
          : []

        if (target.stageId) {
          const isSittingHere =
            reg.currentStageIndex === target.pivot &&
            (reg.registStatus === 'active' || reg.registStatus === 'on_hold')

          const hasAnyHere = here.length > 0
          const hasApprovedHere = here.some((sub) => sub.status === 'approved')

          if (isSittingHere || hasAnyHere) {
            totalVehicles++
          }

          if (isSittingHere && !hasApprovedHere) {
            waitingAction++
          }

          if (hasApprovedHere) {
            completedAction++
          }
        }

        if (reg.registStatus === 'cancelled') {
          buckets.cancelled++
          continue
        }

        const rejectedHere = [...here]
          .filter((sub) => sub.status === 'rejected')
          .sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime())[0]

        if (rejectedHere) {
          buckets.rejected_here++
          const payloadData = safeJsonParse<Record<string, unknown>>(rejectedHere.submittedData, {})

          rejectedItems.push({
            wb_ticket_no: reg.wbTicketNo ?? '',
            plate_number: reg.plateNumber,
            stage_code: rejectedHere.stage?.stageCode ?? 'unknown',
            remarks:
              rejectedHere.remarks ?? (payloadData.remarks ? String(payloadData.remarks) : null),
            rejected_at: rejectedHere.submittedAt.toISOString(),
          })

          continue
        }

        if (reg.registStatus === 'rejected' && here.length === 0) {
          buckets.rejected_upstream++

          const latestRejected = [...reg.submissions]
            .filter((sub) => sub.status === 'rejected')
            .sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime())[0]

          const payloadData = latestRejected
            ? safeJsonParse<Record<string, unknown>>(latestRejected.submittedData, {})
            : {}

          rejectedItems.push({
            wb_ticket_no: reg.wbTicketNo ?? '',
            plate_number: reg.plateNumber,
            stage_code: latestRejected?.stage?.stageCode ?? 'unknown',
            remarks:
              latestRejected?.remarks ?? (payloadData.remarks ? String(payloadData.remarks) : null),
            rejected_at: (latestRejected?.submittedAt ?? reg.updatedAt).toISOString(),
          })

          continue
        }

        const skippedCodes = skippedStageCodesFromFlags(reg.stageFlags)

        if (!target.stageCode || skippedCodes.includes(target.stageCode)) {
          buckets.skipped++
          continue
        }

        const approvedCurrentAttempt = here.some(
          (sub) => sub.status === 'approved' && sub.retryCounter === reg.retryCounter,
        )

        if (
          reg.currentStageIndex === target.pivot &&
          isRegistrationInFlight(reg.registStatus) &&
          !approvedCurrentAttempt
        ) {
          buckets.waiting++
          continue
        }

        if (here.some((sub) => sub.status === 'approved')) {
          buckets.completed++
          continue
        }

        if (isRegistrationInFlight(reg.registStatus)) {
          buckets.not_arrived++
          continue
        }

        buckets.other++
      }

      const registered = registrations.length
      const bucketSum = Object.values(buckets).reduce((acc, value) => acc + value, 0)

      rejectedItems.sort((a, b) => (b.rejected_at ?? '').localeCompare(a.rejected_at ?? ''))

      items.push({
        station: combo.station,
        station_label: STATION_LABELS[combo.station] ?? combo.station,
        commodity_code: combo.commodityCode,
        commodity_name: combo.commodityName,
        statistics: {
          total_vehicles: totalVehicles,
          waiting_action: waitingAction,
          completed_action: completedAction,
          registered,
          cancelled: buckets.cancelled,
          rejected_here: buckets.rejected_here,
          rejected_upstream: buckets.rejected_upstream,
          skipped: buckets.skipped,
          waiting: buckets.waiting,
          completed: buckets.completed,
          not_arrived: buckets.not_arrived,
          other: buckets.other,
          carry_over: carryOver,
          registered_here: registered - buckets.skipped - buckets.cancelled,
          done_today: buckets.completed + carryOver,
          rejected_items: rejectedItems.slice(0, 50),
          identity_ok: registered === bucketSum,
        },
      })
    }

    const allInRange = await dashboardRepository.findRegistrationsCreatedInRange(
      rangeStart,
      rangeEnd,
    )

    const registeredTotal = allInRange.length
    const completedTotal = allInRange.filter((r) => r.registStatus === 'completed').length
    const rejectedTotal = allInRange.filter((r) => r.registStatus === 'rejected').length
    const cancelledTotal = allInRange.filter((r) => r.registStatus === 'cancelled').length
    const activeCount = allInRange.filter((r) => isRegistrationActive(r.registStatus)).length

    return {
      data: items,
      meta: {
        date_from: startDay.date,
        date_to: endDay.date,
        registered: registeredTotal,
        wb_out_completed: completedTotal,
        rejected: rejectedTotal,
        cancelled: cancelledTotal,
        in_progress: Math.max(0, registeredTotal - completedTotal - rejectedTotal - cancelledTotal),
        active_count: activeCount,
      },
    }
  },
}
