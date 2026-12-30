import { CustomError, NotFoundError } from '@awb/server-core'
import { isUnmannedWeighbridge } from '../../config/controllers'
import { env } from '../../config/env'
import { requestOpen, requestSiren } from '../../devices'
import { notifyManagers } from '../notification/notification.service'
import {
  detectOnce,
  fetchHealth,
  fetchHealthOnce,
  isAlwaysOnPort,
  keepEvidence,
  launchStreamer,
  openStream,
  portListening,
  shutdownServer,
  streamsAreRemote,
} from '../../devices/cctv/cctv.streamer'
import {
  MANAGER_SEVERITIES,
  cameraHealth,
  hasFreshFrames,
  judgeCamera,
  streamStatus,
  worstSeverity,
} from './cctv.rules'
import repository from './cctv.repository'
import type {
  CameraHealth,
  CctvLogRow,
  CctvRegistration,
  CctvGateType,
  CctvWeighingCheck,
  StreamerHealth,
  StreamerLaunch,
  TruckBox,
} from '../../types/cctv'

const BASE_PORT = 8765

/** Marks a log set by the test endpoint force-validate; the weighing then passes without a camera check. */
const FORCED = { force_validated: true }

const isForced = (log: CctvLogRow) => {
  try {
    return (
      (JSON.parse(log.detectionLog ?? '{}') as { force_validated?: boolean }).force_validated ===
      true
    )
  } catch {
    return false
  }
}

const SIREN_SECONDS = 5
const MAX_VIEWERS_PER_PORT = 10
const PORTS_CACHE_MS = 5_000

const viewers = new Map<number, number>()
let portsCache: { at: number; ports: Promise<Set<number>> } | null = null

/** Known stream ports, read at most every few seconds: the stream proxy is open without login. */
function knownPorts() {
  if (!portsCache || Date.now() - portsCache.at > PORTS_CACHE_MS)
    portsCache = {
      at: Date.now(),
      ports: repository.knownPorts(),
    }

  return portsCache.ports
}

export const gateTypeOf = (stageCode: string): CctvGateType =>
  stageCode.trim().toLowerCase() === 'wb_out' ? 'OUT' : 'IN'

/** The barrier a truck enters by: side A for WB IN, side B for WB OUT. */
const entrySide = (gateType: CctvGateType) => (gateType === 'OUT' ? 'side_b' : 'side_a')
const exitSide = (gateType: CctvGateType) => (gateType === 'OUT' ? 'side_a' : 'side_b')

/** Same-origin path the console and the Android app load the MJPEG from (see cctv.routes.ts). */
export function streamUrl(port: number | null, side: string | null) {
  return port ? `/cctv-stream/${port}/stream/${side || 'main'}.mjpg` : null
}

/** For the admin screens: one short try, so a list of ports stays fast. */
export async function probePort(port: number) {
  if (hasFreshFrames(await fetchHealthOnce(port, 1500))) return 'healthy'

  return (await portListening(port)) ? 'listening_but_dead' : 'not_listening'
}

const parseBox = (raw: string | null): TruckBox | null => {
  if (!raw) return null

  try {
    return JSON.parse(raw) as TruckBox
  } catch {
    return null
  }
}

async function registrationOrFail(id: string) {
  const registration = await repository.registration(id)

  if (!registration) throw new NotFoundError('Registration not found')

  return registration
}

/** The bridge the truck tapped into, else the plant's first weighbridge. */
async function bridgeOf(registration: CctvRegistration) {
  return (
    (await repository.tappedBridge(registration)) ?? env.SITE_WEIGHBRIDGES.split(',')[0] ?? 'WB1'
  )
}

/** A port no running session uses and no bridge has configured, so two bridges never share a streamer. */
async function freePort() {
  const [running, configured] = await Promise.all([
    repository.runningPorts(),
    repository.configuredPorts(),
  ])

  let port = BASE_PORT

  while (running.has(port) || configured.has(port) || isAlwaysOnPort(port)) port++

  return port
}

/** Health per port, read once per request: two cameras of a bridge share one streamer. */
function healthReader() {
  const cache = new Map<number, Promise<StreamerHealth | null>>()

  return (port: number) => {
    const known = cache.get(port)

    if (known) return known

    const pending = fetchHealth(port)

    cache.set(port, pending)

    return pending
  }
}

/** Reuses a streamer that already sends fresh frames; clears a wedged one before starting a new one. */
async function launchCameras(launch: StreamerLaunch) {
  if (hasFreshFrames(await fetchHealth(launch.port), Object.keys(launch.cameras))) return

  if (streamsAreRemote()) {
    console.warn(`[cctv] remote streamer on port ${launch.port} has no fresh frames`)

    return
  }

  if (await portListening(launch.port)) {
    await shutdownServer(launch.port)
    await new Promise((done) => setTimeout(done, 1500))

    if (await portListening(launch.port)) {
      console.error(`[cctv] port ${launch.port} is still held after a shutdown; clear it by hand`)

      return
    }
  }

  launchStreamer(launch)
}

async function shutdownIfUnused(log: CctvLogRow) {
  if (!log.streamPort || isAlwaysOnPort(log.streamPort)) return

  if (!(await repository.otherRunningOnPort(log.streamPort, log.id)))
    await shutdownServer(log.streamPort)
}

/** Starts the bridge's streamer again when it has stopped itself (idle or runtime limit) during a session. */
async function relaunchIfStopped(registration: CctvRegistration, gateType: CctvGateType) {
  const logs = await repository.currentLogs(registration, gateType, true)
  const port = logs.find((log) => log.streamPort)?.streamPort
  const usage = await usageOfLogs(logs)

  if (!port || !usage) return

  await launchCameras({
    port,
    cameras: Object.fromEntries(logs.map((log) => [log.wbSide || 'main', log.cctvIp ?? ''])),
    commodity: registration.dos[0]?.commodityCode || 'general',
    gateType,
    gatePass: registration.number,
    wbStation: `wb_${usage.toLowerCase()}`,
  })
}

/** Starts both cameras of the bridge (one streamer, one log per side). */
async function startBridge(
  registration: CctvRegistration,
  gateType: CctvGateType,
  usage: string,
  controllerId?: number,
) {
  const rows = await repository.camerasOf(usage)
  const perSide = new Map<string, (typeof rows)[number]>()

  for (const row of rows) {
    const side = row.wbSide || 'main'

    if (!perSide.has(side)) perSide.set(side, row)
  }

  const cameras = [...perSide.values()]

  if (!cameras.length) return []

  if (cameras.length < 2) console.warn(`[cctv] ${usage} has one camera; only that side is checked`)

  const port = cameras.find((row) => row.cctvStreamPort)?.cctvStreamPort ?? (await freePort())
  const now = new Date()

  // A newer tap on the bridge replaces sessions nobody weighed, so the streamer can stop once this one ends.
  await repository.closeRunningOnPort(port, now)

  const logs = await Promise.all(
    cameras.map((row) =>
      repository.createLog({
        registrationId: registration.id,
        flowCode: registration.flowCode,
        stageCode: registration.stageCode,
        controllerId: controllerId ?? row.id,
        cycleCount: registration.cycleCount,
        retryCounter: registration.retryCounter,
        gateType,
        wbSide: row.wbSide,
        cctvIp: row.cctvIp,
        streamPort: port,
        sessionStatus: 'running',
        sessionStartedAt: now,
      }),
    ),
  )

  await launchCameras({
    port,
    cameras: Object.fromEntries(cameras.map((row) => [row.wbSide || 'main', row.cctvIp ?? ''])),
    commodity: registration.dos[0]?.commodityCode || 'general',
    gateType,
    gatePass: registration.number,
    wbStation: `wb_${usage.toLowerCase()}`,
  })

  return logs
}

async function openSide(usage: string, side: string) {
  const barriers = await repository.barriersOf(usage, side)

  return barriers.map((barrier) => requestOpen(barrier.id))
}

async function usageOfLogs(logs: CctvLogRow[]) {
  const controllerId = logs.find((log) => log.controllerId)?.controllerId

  return controllerId ? ((await repository.controller(controllerId))?.usage ?? null) : null
}

async function sounds(usage: string | null, gateType: CctvGateType) {
  if (!usage) return

  for (const barrier of await repository.barriersOf(usage, entrySide(gateType)))
    requestSiren(barrier.id, SIREN_SECONDS)
}

/**
 * Live camera status. `lock` stores the truck box as the position baseline: `first` only when none
 * is set yet, `replace` always (the truck has surely stopped), `none` never.
 */
async function statusOf(
  registration: CctvRegistration,
  gateType: CctvGateType,
  lock: 'first' | 'replace' | 'none' = 'first',
) {
  const logs = await repository.currentLogs(registration, gateType)

  if (!logs.length) return null

  const read = healthReader()

  const cameras = await Promise.all(
    logs.map(async (log) => {
      let stream: 'live' | 'reconnecting' | 'unknown' = 'unknown'
      let current = log

      if (log.sessionStatus === 'running' && log.streamPort) {
        const health = cameraHealth(await read(log.streamPort), log.wbSide)

        stream = health ? streamStatus(health) : 'reconnecting'

        if (health && stream !== 'reconnecting') {
          const trucks = health.chair_count ?? log.truckCount ?? 0

          const seen = trucks >= 1 && health.truck_bbox ? JSON.stringify(health.truck_bbox) : null

          const lockBox =
            lock === 'replace'
              ? (seen ?? log.lockTruckBbox)
              : (log.lockTruckBbox ?? (lock === 'first' ? seen : null))

          current = await repository.updateLog(log.id, {
            personCount: health.people_count ?? health.person_count ?? log.personCount,
            truckCount: trucks,
            jerrycanCount: health.jerrycan_count ?? log.jerrycanCount,
            lockTruckBbox: lockBox,
            detectionLog: JSON.stringify((health.detection_log ?? []).slice(-50)),
          })
        }
      }

      const offline = stream === 'reconnecting'

      return {
        cctv_log_id: current.id,
        wb_side: current.wbSide,
        session_status: current.sessionStatus,
        stream_status: stream,
        person_count: offline ? 0 : current.personCount,
        truck_count: offline ? 0 : current.truckCount,
        jerrycan_count: current.jerrycanCount,
        is_valid: current.isValid,
        error_message: current.errorMessage,
        stream_url: streamUrl(current.streamPort, current.wbSide),
        position_locked: current.lockTruckBbox !== null,
      }
    }),
  )

  const sessionStatus = cameras.some((c) => c.session_status === 'running')
    ? 'running'
    : cameras.some((c) => c.session_status === 'failed')
      ? 'failed'
      : 'completed'

  const streamState = cameras.some((c) => c.stream_status === 'reconnecting')
    ? 'reconnecting'
    : cameras.some((c) => c.stream_status === 'live')
      ? 'live'
      : 'unknown'

  const jerrycans = cameras.flatMap((c) => (c.jerrycan_count === null ? [] : [c.jerrycan_count]))
  const [primary] = cameras
  const [latest] = logs

  if (!primary || !latest) return null

  return {
    cctv_log_id: primary.cctv_log_id,
    session_status: sessionStatus,
    stream_status: streamState,
    person_count: primary.person_count,
    truck_count: primary.truck_count,
    jerrycan_count: jerrycans.length ? Math.max(...jerrycans) : null,
    is_valid: cameras.every((c) => c.is_valid === true),
    error_message: primary.error_message,
    stream_url: primary.stream_url,
    cameras,
    started_at: latest.sessionStartedAt,
    stopped_at: latest.sessionStoppedAt,
  }
}

/** Up to six saved frames nearest the weigh instant. */
function framesNear(health: CameraHealth | null, weighedAt: Date) {
  const frames = (health?.detection_log ?? []).flatMap((detection) => {
    const time = detection.timestamp ? Date.parse(detection.timestamp) : NaN

    return detection.saved_image && !Number.isNaN(time)
      ? [
          {
            path: detection.saved_image,
            distance: Math.abs(time - weighedAt.getTime()),
          },
        ]
      : []
  })

  return [
    ...new Set(frames.sort((a, b) => a.distance - b.distance).map((frame) => frame.path)),
  ].slice(0, 6)
}

function weighingMessage(check: Omit<CctvWeighingCheck, 'message'>) {
  if (check.status === 'not_positioned')
    return 'Truk belum terdeteksi di posisi timbang. Pastikan truk berhenti tepat di zona kamera, lalu timbang lagi.'

  if (check.status !== 'invalid') return ''

  return check.needsManager
    ? `Validasi CCTV gagal (${check.severity ?? 'tidak diketahui'}). Berat disimpan; truk menunggu keputusan manajer.`
    : `Validasi CCTV belum lolos (${check.severity}). Pastikan posisi truk dan kabin kosong, lalu timbang lagi.`
}

export default {
  gateTypeOf,

  /** WB tap: starts the cameras of the tapped bridge. Never throws, so a camera fault never blocks a barrier. */
  async onWbTap(registrationId: string, stageCode: string, usage: string, controllerId: number) {
    if (env.CCTV_ENABLED !== 'true') return

    try {
      const registration = await registrationOrFail(registrationId)

      await startBridge(registration, gateTypeOf(stageCode), usage, controllerId)
    } catch (error) {
      console.error(`[cctv] start at ${usage} failed:`, error)
    }
  },

  async start(registrationId: string, gateType: CctvGateType, usage?: string) {
    const registration = await registrationOrFail(registrationId)

    usage ??= await bridgeOf(registration)

    if (registration.status !== 'ACTIVE')
      throw new CustomError(`Registration is not active (status: ${registration.status})`, 422)

    const logs = await startBridge(registration, gateType, usage)

    if (!logs.length)
      throw new CustomError(`No camera is set up for ${usage} (mst_controller.cctv_ip)`, 422)

    return {
      cctv_log_ids: logs.map((log) => log.id),
      session_status: 'running',
      cameras: logs.length,
      stream_urls: logs.map((log) => streamUrl(log.streamPort, log.wbSide)),
      started_at: logs[0]?.sessionStartedAt ?? null,
    }
  },

  async stop(registrationId: string, gateType: CctvGateType) {
    const registration = await registrationOrFail(registrationId)
    const logs = await repository.currentLogs(registration, gateType, true)
    const read = healthReader()
    const stopped = []

    for (const log of logs) {
      const health = log.streamPort ? cameraHealth(await read(log.streamPort), log.wbSide) : null
      const now = new Date()

      if (health) {
        const verdict = judgeCamera(health, now, parseBox(log.lockTruckBbox))

        stopped.push(
          await repository.updateLog(log.id, {
            sessionStatus: 'completed',
            sessionStoppedAt: now,
            personCount: health.people_count ?? health.person_count ?? null,
            truckCount: health.chair_count ?? null,
            jerrycanCount: health.jerrycan_count ?? null,
            detectionLog: JSON.stringify({
              session_stopped_at: now.toISOString(),
              total_detections: health.detection_log?.length ?? 0,
            }),
            isValid: verdict.isValid,
            severity: verdict.severity,
          }),
        )
      } else {
        stopped.push(
          await repository.updateLog(log.id, {
            sessionStatus: 'failed',
            sessionStoppedAt: now,
            isValid: true,
            severity: null,
            errorMessage: 'The camera health could not be read; passed without a check.',
          }),
        )
      }

      await shutdownIfUnused(log)
    }

    return stopped.map((log) => ({
      cctv_log_id: log.id,
      wb_side: log.wbSide,
      session_status: log.sessionStatus,
      person_count: log.personCount,
      truck_count: log.truckCount,
      jerrycan_count: log.jerrycanCount,
      is_valid: log.isValid,
    }))
  },

  /**
   * Kiosk data-reader tap: the truck has stopped and the driver got out, so its box becomes the
   * position baseline for the weighing. Never throws.
   */
  async lockPosition(registrationId: string, stageCode: string) {
    if (env.CCTV_ENABLED !== 'true') return false

    try {
      const registration = await registrationOrFail(registrationId)

      await relaunchIfStopped(registration, gateTypeOf(stageCode))

      const status = await statusOf(registration, gateTypeOf(stageCode), 'replace')

      return Boolean(status?.cameras.every((camera) => camera.position_locked))
    } catch (error) {
      console.error('[cctv] position lock failed:', error)

      return false
    }
  },

  async status(registrationId: string, gateType: CctvGateType) {
    return statusOf(await registrationOrFail(registrationId), gateType)
  },

  /**
   * Checks a weighing against both cameras of the bridge, around the weigh instant.
   * A camera that cannot be read or has no session passes; a person in the perimeter or a jerrycan fails.
   */
  async checkWeighing(registrationId: string, gateType: CctvGateType, weighedAt: Date) {
    const result = (check: Omit<CctvWeighingCheck, 'message'>): CctvWeighingCheck => ({
      ...check,
      message: weighingMessage(check),
    })

    if (env.CCTV_ENABLED !== 'true')
      return result({
        status: 'skipped',
        severity: null,
        needsManager: false,
        cameras: 0,
      })

    const registration = await registrationOrFail(registrationId)
    const forcedLogs = await repository.currentLogs(registration, gateType)

    if (forcedLogs.length && forcedLogs.every(isForced)) {
      await repository.setResult(registration.id, gateType, true, null, false)

      return result({
        status: 'valid',
        severity: null,
        needsManager: false,
        cameras: forcedLogs.length,
      })
    }

    const logs = await repository.currentLogs(registration, gateType)

    // For now a weighing without camera sessions (cameras off, barrier opened by hand) passes (K-105).
    if (!logs.length)
      return result({
        status: 'skipped',
        severity: null,
        needsManager: false,
        cameras: 0,
      })

    if (env.CCTV_REQUIRE_POSITION_LOCK === 'true') {
      const live = await statusOf(registration, gateType, 'none')

      if (!live?.cameras.some((camera) => (camera.truck_count ?? 0) >= 1))
        return result({
          status: 'not_positioned',
          severity: null,
          needsManager: false,
          cameras: 0,
        })
    }

    const read = healthReader()

    const judged = await Promise.all(
      logs.map(async (log) => {
        const health = log.streamPort ? cameraHealth(await read(log.streamPort), log.wbSide) : null

        return {
          log,
          health,
          verdict: judgeCamera(health, weighedAt, parseBox(log.lockTruckBbox)),
        }
      }),
    )

    const allValid = judged.every(({ verdict }) => verdict.isValid)
    const severity = allValid ? null : worstSeverity(judged.map(({ verdict }) => verdict.severity))

    const needsManager = !allValid && (severity === null || MANAGER_SEVERITIES.includes(severity))
    // A minor fault is weighed again: the cameras keep running and nothing is stored against the truck.
    const weighAgain = !allValid && !needsManager

    for (const { log, health, verdict } of judged)
      await repository.updateLog(log.id, {
        ...(weighAgain
          ? {}
          : {
              sessionStatus: verdict.passedWithoutCheck ? 'failed' : 'completed',
              sessionStoppedAt: new Date(),
              photos: JSON.stringify(keepEvidence(framesNear(health, weighedAt), registration.id)),
            }),
        personCount: verdict.personCount,
        truckCount: verdict.truckCount,
        jerrycanCount: verdict.jerrycanCount,
        isValid: verdict.isValid,
        severity: verdict.severity,
        errorMessage: verdict.passedWithoutCheck,
        detectionLog: JSON.stringify({
          window_start: verdict.windowStart.toISOString(),
          window_end: verdict.windowEnd.toISOString(),
          detections: verdict.detections,
          position_deviation: verdict.positionDeviation,
        }),
      })

    if (weighAgain)
      return result({
        status: 'invalid',
        severity,
        needsManager,
        cameras: logs.length,
      })

    await Promise.all(logs.map((log) => shutdownIfUnused(log)))

    await repository.setResult(
      registration.id,
      gateType,
      allValid,
      severity,
      !allValid && needsManager && gateType === 'OUT' && registration.cctvOverrideApproved,
    )

    if (needsManager) {
      await repository.flagDriver(registration, gateType)
      await sounds(await usageOfLogs(logs), gateType)

      // Not awaited: a push to the managers' phones must never slow down or fail the weighing.
      void notifyManagers(
        'CCTV Tidak Valid',
        `${registration.plateNumber} (${registration.number}) butuh keputusan manager — severity: ${severity ?? 'undetermined'}.`,
        {
          registration_id: registration.id,
          severity,
          type: 'cctv_invalid',
        },
        gateType === 'IN' ? 'wb_in' : 'wb_out',
      )
    }

    return result({
      status: allValid ? 'valid' : 'invalid',
      severity,
      needsManager,
      cameras: logs.length,
    })
  },

  /** Testing without cameras: marks this visit of the WB stage as checked and valid. */
  async forceValidate(registrationId: string, gateType: CctvGateType) {
    const registration = await registrationOrFail(registrationId)
    const running = await repository.currentLogs(registration, gateType, true)
    const now = new Date()

    const logs = running.length
      ? await Promise.all(
          running.map(async (log) => {
            if (log.streamPort) await shutdownServer(log.streamPort)

            return repository.updateLog(log.id, {
              sessionStatus: 'completed',
              sessionStoppedAt: now,
              personCount: 0,
              isValid: true,
              severity: null,
              detectionLog: JSON.stringify(FORCED),
            })
          }),
        )
      : [
          await repository.createLog({
            registrationId: registration.id,
            flowCode: registration.flowCode,
            stageCode: registration.stageCode,
            cycleCount: registration.cycleCount,
            retryCounter: registration.retryCounter,
            gateType,
            sessionStatus: 'completed',
            sessionStartedAt: now,
            sessionStoppedAt: now,
            personCount: 0,
            isValid: true,
            detectionLog: JSON.stringify({
              ...FORCED,
              note: 'No camera connected',
            }),
          }),
        ]

    await repository.setResult(registration.id, gateType, true, null, false)

    return {
      cctv_log_ids: logs.map((log) => log.id),
      session_status: 'completed',
      is_valid: true,
      cctv_validation: true,
    }
  },

  async detect(
    registrationId: string,
    gateType: CctvGateType,
    usage: string | undefined,
    timeoutSeconds: number,
  ) {
    const registration = await registrationOrFail(registrationId)

    usage ??= await bridgeOf(registration)

    if (registration.status !== 'ACTIVE') throw new CustomError('Registration is not active', 422)

    const cameras = (await repository.camerasOf(usage)).filter((row) => row.cctvIp)

    if (!cameras.length)
      throw new CustomError(`No camera is set up for ${usage} (mst_controller.cctv_ip)`, 422)

    const output = await detectOnce(
      {
        cameras: Object.fromEntries(cameras.map((row) => [row.wbSide || 'main', row.cctvIp ?? ''])),
        commodity: registration.dos[0]?.commodityCode || 'general',
        gateType,
        gatePass: registration.number,
        wbStation: `wb_${usage.toLowerCase()}`,
      },
      timeoutSeconds,
    ).catch((error: unknown) => {
      throw new CustomError(
        `CCTV detection failed: ${error instanceof Error ? error.message : String(error)}`,
        502,
      )
    })

    const detections =
      output && typeof output === 'object'
        ? Object.values(output).flatMap((perCamera) => (Array.isArray(perCamera) ? perCamera : []))
        : []

    return {
      detections,
      count: detections.length,
    }
  },

  /** A camera's MJPEG for the stream proxy; `release` must run when the viewer leaves. */
  async stream(port: number, label: string) {
    if (!(await knownPorts()).has(port)) throw new CustomError('Unknown stream port', 404)

    if ((viewers.get(port) ?? 0) >= MAX_VIEWERS_PER_PORT)
      throw new CustomError('Too many viewers on this stream', 429)

    viewers.set(port, (viewers.get(port) ?? 0) + 1)

    const { response, close } = openStream(port, label)
    let released = false

    const release = () => {
      if (released) return

      released = true
      close()
      viewers.set(port, (viewers.get(port) ?? 1) - 1)
    }

    const upstream = await response

    if (!upstream) {
      release()
      throw new CustomError('Stream unavailable', 502)
    }

    return {
      upstream,
      release,
    }
  },

  /**
   * After a manager's CCTV decision on a staffed bridge: approve opens both barriers, reject only the entry.
   * False when the barrier the truck needs did not open; null when there was none to open here.
   */
  async afterDecision(
    registrationId: string,
    stageCode: string,
    decision: 'approve' | 'reject',
  ): Promise<boolean | null> {
    const registration = await repository.registration(registrationId)

    if (!registration) return null

    const gateType = gateTypeOf(stageCode)
    const usage = await usageOfLogs(await repository.currentLogs(registration, gateType))

    // An unmanned lane opens its own barriers (lane.service afterCctvDecision).
    if (!usage || (await isUnmannedWeighbridge(usage))) return null

    const entry = await openSide(usage, entrySide(gateType))

    if (decision === 'reject') return entry.includes('sent')

    return (await openSide(usage, exitSide(gateType))).includes('sent')
  },
}
