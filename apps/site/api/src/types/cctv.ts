import type { CctvLog, Prisma } from '../generated/prisma/client'
import type { CCTV_REGISTRATION_SELECT } from '../modules/cctv/cctv.repository'

export type CctvGateType = 'IN' | 'OUT'

export type CctvSeverity = 'low' | 'medium' | 'high' | 'critical'

export type CctvSessionStatus = 'running' | 'completed' | 'failed'

export type CctvStreamStatus = 'live' | 'reconnecting' | 'unknown'

/** Normalised truck box, 0 to 1 of the frame. */
export interface TruckBox {
  x: number
  y: number
  w: number
  h: number
}

/** One timestamped detection the streamer keeps in its detection_log. */
export interface CctvDetection {
  timestamp?: string
  person_count?: number | null
  jerrycan_count?: number | null
  truck_bbox?: TruckBox | null
  saved_image?: string
  [key: string]: unknown
}

/** /health of one camera, or of the whole streamer when it serves a single camera. */
export interface CameraHealth {
  ready?: boolean
  stream_healthy?: boolean
  frame_age_seconds?: number | null
  last_frame_at?: number | null
  people_count?: number | null
  person_count?: number | null
  chair_count?: number | null
  truck_bbox?: TruckBox | null
  jerrycan_count?: number | null
  detection_log?: CctvDetection[]
  error?: string | null
}

export interface StreamerHealth extends CameraHealth {
  cameras?: Record<string, CameraHealth>
}

export interface StreamerLaunch {
  port: number
  /** Side label (side_a, side_b, main) to camera IP. */
  cameras: Record<string, string>
  commodity: string
  gateType: CctvGateType
  gatePass: string
  wbStation: string
}

/** The outcome of checking a weighing against the cameras of its bridge. */
export interface CctvWeighingCheck {
  status: 'valid' | 'invalid' | 'skipped' | 'not_positioned'
  severity: CctvSeverity | null
  /** High or critical: the truck waits for a manager; low or medium: the operator weighs again. */
  needsManager: boolean
  cameras: number
  message: string
}

export interface CameraVerdict {
  isValid: boolean
  severity: CctvSeverity | null
  /** Set when the camera could not be judged; such a camera passes so a broken camera never stops the mill. */
  passedWithoutCheck: string | null
  personCount: number | null
  truckCount: number | null
  jerrycanCount: number | null
  detections: CctvDetection[]
  positionDeviation: number | null
  windowStart: Date
  windowEnd: Date
}

export type CctvRegistration = Prisma.RegistrationGetPayload<{
  select: typeof CCTV_REGISTRATION_SELECT
}>

export type CctvLogRow = CctvLog
