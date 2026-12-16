import { env } from '../../config/env'
import type {
  CameraHealth,
  CameraVerdict,
  CctvDetection,
  CctvSeverity,
  CctvStreamStatus,
  StreamerHealth,
  TruckBox,
} from '../../types/cctv'

const SEVERITY_ORDER: CctvSeverity[] = ['low', 'medium', 'high', 'critical']

/** Severities a manager decides on; a lower one is for the operator to weigh again. */
export const MANAGER_SEVERITIES: CctvSeverity[] = ['high', 'critical']

export function worstSeverity(values: (CctvSeverity | null | undefined)[]): CctvSeverity | null {
  return values.reduce<CctvSeverity | null>(
    (worst, value) =>
      value && (!worst || SEVERITY_ORDER.indexOf(value) > SEVERITY_ORDER.indexOf(worst))
        ? value
        : worst,
    null,
  )
}

/** Nobody inside the perimeter and, when enforced, no jerrycan. A missing jerrycan count never blocks. */
export function verdict(people: number | null | undefined, jerrycans: number | null | undefined) {
  if ((people ?? 0) !== 0) return false

  if (env.CCTV_JERRYCAN_BLOCKS !== 'true' || jerrycans === null || jerrycans === undefined)
    return true

  return jerrycans === 0
}

/** Anyone in the perimeter or a jerrycan is critical; an unreachable camera is medium. */
export function severityFor(
  people: number | null | undefined,
  jerrycans: number | null | undefined,
  reachable: boolean,
): CctvSeverity | null {
  if (!reachable) return 'medium'

  if ((jerrycans ?? 0) > 0) return 'critical'

  return people ? 'critical' : null
}

/** Drift is 1 - IoU against the box locked when the truck stopped; each 0.15 past the tolerance is a step worse. */
export function severityForDrift(
  deviation: number | null,
  baselineMissing: boolean,
): CctvSeverity | null {
  if (baselineMissing) return 'medium'

  const tolerance = env.CCTV_POSITION_DRIFT_TOLERANCE

  if (deviation === null || deviation <= tolerance) return null

  const excess = deviation - tolerance

  return excess <= 0.15 ? 'low' : excess <= 0.3 ? 'medium' : excess <= 0.45 ? 'high' : 'critical'
}

export function boxIou(a: TruckBox, b: TruckBox) {
  const width = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const height = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  const intersection = width * height
  const union = a.w * a.h + b.w * b.h - intersection

  return union > 0 ? intersection / union : 0
}

/** One camera's part of /health: a bridge streamer reports `cameras.<side>`, a single camera reports flat. */
export function cameraHealth(health: StreamerHealth | null, side: string | null) {
  if (!health) return null

  if (health.cameras && typeof health.cameras === 'object')
    return health.cameras[side || 'main'] ?? null

  return health
}

export function streamStatus(health: CameraHealth | null, nowMs = Date.now()): CctvStreamStatus {
  if (!health) return 'reconnecting'

  let age = typeof health.frame_age_seconds === 'number' ? health.frame_age_seconds : null

  if (age === null && typeof health.last_frame_at === 'number')
    age = Math.max(0, nowMs / 1000 - health.last_frame_at)

  if (age === null) return health.ready === false ? 'reconnecting' : 'unknown'

  const fresh = age <= env.CCTV_STALE_AFTER_SECONDS
  const healthy = health.stream_healthy ?? (health.ready === true && fresh)

  return healthy && !health.error && fresh ? 'live' : 'reconnecting'
}

/** A running streamer is reused only when every wanted camera sends fresh frames. */
export function hasFreshFrames(health: StreamerHealth | null, sides?: string[]) {
  if (!health) return false

  if (health.cameras && typeof health.cameras === 'object') {
    const cameras = health.cameras
    const wanted = sides?.length ? sides : Object.keys(cameras)

    return (
      wanted.length > 0 && wanted.every((side) => streamStatus(cameras[side] ?? null) === 'live')
    )
  }

  return streamStatus(health) === 'live'
}

const timeOf = (detection: CctvDetection) => {
  const time = detection.timestamp ? Date.parse(detection.timestamp) : NaN

  return Number.isNaN(time) ? null : time
}

/** One camera around the weigh instant: nobody in the perimeter and, when required, the truck where it locked. */
export function judgeCamera(
  health: CameraHealth | null,
  weighedAt: Date,
  lockBox: TruckBox | null,
): CameraVerdict {
  const windowMs = env.CCTV_WINDOW_SECONDS * 1000
  const windowStart = new Date(weighedAt.getTime() - windowMs)
  const windowEnd = new Date(weighedAt.getTime() + windowMs)

  const base = {
    windowStart,
    windowEnd,
    detections: [],
    positionDeviation: null,
  }

  if (!health)
    return {
      ...base,
      isValid: true,
      severity: null,
      passedWithoutCheck:
        'The camera health could not be read at weigh time; passed without a check.',
      personCount: null,
      truckCount: null,
      jerrycanCount: null,
    }

  if (streamStatus(health) === 'reconnecting')
    return {
      ...base,
      isValid: true,
      severity: null,
      passedWithoutCheck:
        'The camera frame was stale or reconnecting at weigh time; passed without a check.',
      personCount: null,
      truckCount: null,
      jerrycanCount: null,
    }

  const detections = (health.detection_log ?? []).filter((detection) => {
    const time = timeOf(detection)

    return time !== null && time >= windowStart.getTime() && time <= windowEnd.getTime()
  })

  const counts = (key: 'person_count' | 'jerrycan_count') =>
    detections.flatMap((detection) =>
      typeof detection[key] === 'number' ? [detection[key] as number] : [],
    )

  const people = health.people_count ?? health.person_count ?? 0
  const windowPeople = counts('person_count')

  const personValid = windowPeople.length
    ? windowPeople.every((count) => count === 0)
    : people === 0

  const peopleSeen = windowPeople.length ? Math.max(...windowPeople) : people

  const jerrycans = health.jerrycan_count ?? null
  const windowJerrycans = counts('jerrycan_count')
  const jerrycansSeen = windowJerrycans.length ? Math.max(...windowJerrycans) : jerrycans
  const jerrycanValid = verdict(0, jerrycansSeen)

  const positionRequired = env.CCTV_REQUIRE_POSITION_LOCK === 'true'
  let positionDeviation: number | null = null
  let baselineMissing = false

  if (positionRequired) {
    const nearest = detections
      .filter((detection) => detection.truck_bbox)
      .sort(
        (a, b) =>
          Math.abs((timeOf(a) ?? 0) - weighedAt.getTime()) -
          Math.abs((timeOf(b) ?? 0) - weighedAt.getTime()),
      )[0]?.truck_bbox

    const weighBox = nearest ?? health.truck_bbox ?? null

    // Without a lock (no data-reader tap) only "truck in the zone" is checked, before this.
    if (lockBox && weighBox) positionDeviation = 1 - boxIou(lockBox, weighBox)
    else if (lockBox) baselineMissing = true
  }

  const positionValid =
    !positionRequired ||
    !lockBox ||
    (!baselineMissing &&
      positionDeviation !== null &&
      positionDeviation <= env.CCTV_POSITION_DRIFT_TOLERANCE)

  const isValid = personValid && jerrycanValid && positionValid

  return {
    ...base,
    detections,
    positionDeviation,
    isValid,
    severity: isValid
      ? null
      : worstSeverity([
          severityFor(personValid ? 0 : peopleSeen || 1, jerrycanValid ? 0 : jerrycansSeen, true),
          positionRequired && lockBox ? severityForDrift(positionDeviation, baselineMissing) : null,
        ]),
    passedWithoutCheck: null,
    personCount: people,
    truckCount: health.chair_count ?? 0,
    jerrycanCount: jerrycans,
  }
}
