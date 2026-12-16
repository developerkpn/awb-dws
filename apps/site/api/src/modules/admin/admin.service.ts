import { env } from '../../config/env'
import { controllerStatuses } from '../../devices'
import { MobileApiError, wibDayRangeUtc } from '../../lib/mobile-response'
import { probePort, streamUrl } from '../cctv/cctv.service'
import adminRepository from './admin.repository'
import type { MobileAuthUser } from '../../types/tcs'

function assertAdmin(user: MobileAuthUser | undefined): void {
  if (!user || !user.roles.includes('admin')) {
    throw new MobileApiError('Access denied. Admin role required.', 403)
  }
}

export default {
  async controllerHealth(user: MobileAuthUser) {
    assertAdmin(user)

    const { start: todayStart } = wibDayRangeUtc()

    const [controllers, eventsToday] = await Promise.all([
      adminRepository.findControllers(),
      adminRepository.findControllerEventsSince(todayStart),
    ])

    const runtimeStatuses = controllerStatuses()

    return Promise.all(
      controllers.map(async (c) => {
        const lastEvent = await adminRepository.findLatestEventForController(
          c.controllerIp,
          c.controllerPort,
        )

        const matchingEvents = eventsToday.filter(
          (e) => e.controllerIp === c.controllerIp && e.controllerPort === c.controllerPort,
        )

        const runtimeEntry = runtimeStatuses[c.id] === 'connected'

        return {
          controller_id: c.id,
          controller_ip: c.controllerIp,
          controller_port: c.controllerPort,
          usage: c.usage,
          wb_side: c.wbSide,
          pc_ip: c.pcIp,
          is_active: c.isActive,
          is_wb_controller: c.isWbController,
          listener_status: runtimeEntry ? 'alive' : 'dead_or_not_running',
          last_event_type: lastEvent?.eventType ?? null,
          last_event_detail: lastEvent?.detail ?? null,
          last_event_at: lastEvent ? lastEvent.occurredAt.toISOString() : null,
          disconnects_today: matchingEvents.filter((e) => e.eventType === 'connection_lost').length,
          connect_failures_today: matchingEvents.filter((e) => e.eventType === 'connect_failed')
            .length,
        }
      }),
    )
  },

  async cctvHealth(user: MobileAuthUser) {
    assertAdmin(user)
    const logs = await adminRepository.findRunningCctvLogs()
    const seenPorts = new Set<number>()
    const result = []

    for (const log of logs) {
      if (!log.streamPort || seenPorts.has(log.streamPort)) {
        continue
      }

      seenPorts.add(log.streamPort)

      result.push({
        stream_port: log.streamPort,
        gate_type: log.gateType,
        wb_side: log.wbSide,
        plate_number: log.registration?.plateNumber ?? null,
        wb_ticket_no: log.registration?.number ?? null,
        session_started_at: log.sessionStartedAt ? log.sessionStartedAt.toISOString() : null,
        db_session_status: log.sessionStatus,
        live_probe: await probePort(log.streamPort),
        stream_url: streamUrl(log.streamPort, log.wbSide),
      })
    }

    return result
  },

  async wbStationStatus(user: MobileAuthUser) {
    assertAdmin(user)
    const activeRegs = await adminRepository.findActiveWbRegistrations()

    // A truck is on a bridge once it tapped in at that bridge's barrier for its current WB stage.
    return env.SITE_WEIGHBRIDGES.split(',').map((usage) => {
      const reg =
        activeRegs.find((r) => {
          const tap = r.tapRecords[0]

          return (
            tap?.tapType === 'IN' &&
            tap.stageCode === r.stageCode &&
            tap.cycleCount === r.cycleCount &&
            tap.controllerUsage === usage
          )
        }) ?? null

      return {
        usage,
        busy: Boolean(reg),
        plate_number: reg?.plateNumber ?? null,
        wb_ticket_no: reg?.number ?? null,
        stage_code: reg?.stageCode ?? null,
        registration_id: reg?.id ?? null,
      }
    })
  },

  async wbOverview(user: MobileAuthUser) {
    assertAdmin(user)

    const [controllers, cctvLogs, stationStatuses] = await Promise.all([
      this.controllerHealth(user),
      adminRepository.findRunningCctvLogs(),
      this.wbStationStatus(user),
    ])

    const dbControllers = await adminRepository.findControllers()
    const statusByUsage = new Map(stationStatuses.map((s) => [s.usage, s]))
    const wb: Record<string, unknown> = {}

    for (const usage of ['WB1', 'WB2', 'WB3']) {
      const st = statusByUsage.get(usage)
      const sideData: Record<string, unknown> = {}

      for (const side of ['side_a', 'side_b']) {
        const dbCtrl = dbControllers.find((c) => c.usage === usage && c.wbSide === side)

        const ctrlHealth = dbCtrl
          ? (controllers.find((ch) => ch.controller_id === dbCtrl.id) ?? null)
          : null

        const log = dbCtrl?.cctvStreamPort
          ? (cctvLogs.find((l) => l.streamPort === dbCtrl.cctvStreamPort && l.wbSide === side) ??
            null)
          : null

        sideData[side] = {
          controller: ctrlHealth,
          cctv: log
            ? {
                stream_port: log.streamPort,
                gate_type: log.gateType,
                wb_side: log.wbSide,
                plate_number: log.registration?.plateNumber ?? null,
                wb_ticket_no: log.registration?.number ?? null,
                session_started_at: log.sessionStartedAt
                  ? log.sessionStartedAt.toISOString()
                  : null,
                db_session_status: log.sessionStatus,
                live_probe: log.streamPort ? await probePort(log.streamPort) : 'not_listening',
                stream_url: streamUrl(log.streamPort, log.wbSide),
              }
            : null,
        }
      }

      wb[usage] = {
        wb_status: {
          busy: st?.busy ?? false,
          plate_number: st?.plate_number ?? null,
          wb_ticket_no: st?.wb_ticket_no ?? null,
          stage_code: st?.stage_code ?? null,
          registration_id: st?.registration_id ?? null,
        },
        sides: sideData,
      }
    }

    return {
      wb,
      station_controllers: controllers.filter((c) => !c.is_wb_controller),
    }
  },
}
