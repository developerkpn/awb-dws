import type { WeighingStep } from '@awb/contracts'
import { CustomError } from '@awb/server-core'
import { z } from 'zod'
import { prisma } from './prisma'
import type { ControllerConfig } from '../types/controller'
import type { KioskReader } from '../types/lane'

const whole = (fallback: number, min = 1) => z.coerce.number().int().min(min).catch(fallback)

/** `gate_config` of mst_controller (snake_case JSON); missing or invalid keys fall back to the defaults. */
export const gateConfigSchema = z
  .object({
    terminator: z.string().catch('\r\n'),
    open_cmd: z.string().min(1).catch('OPEN1'),
    close_cmd: z.string().min(1).catch('OPEN2'),
    traffic_output: z.coerce.number().int().min(1).max(9).nullable().catch(3),
    traffic_mode: z.enum(['latch', 'toggle']).catch('latch'),
    traffic_toggle_cmd: z.string().min(1).catch('OPEN3'),
    info_cmd: z.string().catch('INFO'),
    tracked_inputs: z.array(z.coerce.number().int().min(1).max(9)).nullable().catch(null),
    input_count: whole(3),
    position_input: z.coerce.number().int().min(1).max(9).nullable().catch(null),
    reopen_on_obstacle: z.boolean().catch(true),
    close_travel_seconds: whole(5),
    all_clear_hold_seconds: whole(2, 0),
    info_poll_seconds: whole(2),
    max_open_seconds: whole(120),
    alert_repeat_seconds: whole(60),
    reader: z.coerce.number().int().min(1).max(9).nullable().catch(null),
    kiosk_reader: z.coerce.number().int().min(1).max(9).nullable().catch(null),
    capture_reader: z.coerce.number().int().min(1).max(9).nullable().catch(null),
    kiosk_ip: z.string().trim().min(1).nullable().catch(null),
  })
  .transform((c) => ({
    terminator: c.terminator,
    openCmd: c.open_cmd,
    closeCmd: c.close_cmd,
    trafficOutput: c.traffic_output,
    trafficMode: c.traffic_mode,
    trafficToggleCmd: c.traffic_toggle_cmd,
    infoCmd: c.info_cmd,
    trackedInputs: c.tracked_inputs?.length
      ? [...new Set(c.tracked_inputs)]
      : Array.from({ length: c.input_count }, (_, i) => i + 1),
    positionInput: c.position_input,
    reopenOnObstacle: c.reopen_on_obstacle,
    closeTravelSeconds: c.close_travel_seconds,
    allClearHoldSeconds: c.all_clear_hold_seconds,
    infoPollSeconds: c.info_poll_seconds,
    maxOpenSeconds: c.max_open_seconds,
    alertRepeatSeconds: c.alert_repeat_seconds,
    reader: c.reader,
    kioskReader: c.kiosk_reader,
    captureReader: c.capture_reader,
    kioskIp: c.kiosk_ip,
  }))

export function parseGateConfig(raw: string | null): ControllerConfig['gate'] {
  let value: unknown

  try {
    value = raw ? JSON.parse(raw) : {}
  } catch {
    value = {}
  }

  return gateConfigSchema.parse(value && typeof value === 'object' ? value : {})
}

/** Active rows of mst_controller, the plant's controllers (2 per weighbridge plus station readers). */
export async function loadControllers(): Promise<ControllerConfig[]> {
  const rows = await prisma.controller.findMany({
    where: { isActive: true },
    orderBy: { id: 'asc' },
  })

  return rows.map((row) => ({
    id: row.id,
    host: row.controllerIp.trim(),
    port: row.controllerPort,
    usage: row.usage?.trim().toUpperCase() || null,
    wbSide: row.wbSide?.trim().toLowerCase() || null,
    isWbController: row.isWbController,
    sensorCount: row.sensorCount,
    gate: parseGateConfig(row.gateConfig),
  }))
}

/** A kiosk reader on the board itself, or a USB reader on the kiosk PC. */
export const hasKiosk = (c: ControllerConfig) =>
  c.gate.kioskReader !== null || c.gate.kioskIp !== null

/** Weighbridges whose trucks weigh themselves: any of their controllers has a kiosk reader. */
export async function unmannedWeighbridges() {
  return new Set(
    (await loadControllers()).flatMap((c) => (c.usage && hasKiosk(c) ? [c.usage] : [])),
  )
}

export async function isUnmannedWeighbridge(code: string | null) {
  return Boolean(code) && (await unmannedWeighbridges()).has(code as string)
}

/** WB IN enters at side A and leaves at side B; WB OUT goes the other way. */
export const bridgeSides = (step: WeighingStep) =>
  step === 'FIRST'
    ? {
        entry: 'side_a',
        exit: 'side_b',
      }
    : {
        entry: 'side_b',
        exit: 'side_a',
      }

/** The barrier rows of one side of a weighbridge. */
export function barriersOf(controllers: ControllerConfig[], lane: string, side: string) {
  return controllers.filter((c) => c.isWbController && c.usage === lane && c.wbSide === side)
}

/**
 * The kiosk reader of a WB lane on this board: `kiosk_reader` shows the truck, `capture_reader` weighs it.
 * Without a `capture_reader` both kiosk taps go to `kiosk_reader`.
 */
export function kioskReaderAt(
  controllers: ControllerConfig[],
  reader: number,
): { controller: ControllerConfig; kind: KioskReader } | undefined {
  for (const c of controllers) {
    if (!c.isWbController || !c.usage?.startsWith('WB')) continue

    if (c.gate.kioskReader === reader)
      return {
        controller: c,
        kind: c.gate.captureReader === null ? 'both' : 'data',
      }

    if (c.gate.captureReader === reader)
      return {
        controller: c,
        kind: 'capture',
      }
  }

  return undefined
}

/** The WB controller whose kiosk PC (`kiosk_ip`) has this address; its USB reader takes both kiosk taps. */
export function kioskPcAt(
  controllers: ControllerConfig[],
  ip: string,
): ControllerConfig | undefined {
  const rows = controllers.filter(
    (c) => c.isWbController && c.usage?.startsWith('WB') && c.gate.kioskIp === ip,
  )

  // A PC set up for two weighbridges could weigh the truck on the wrong one.
  if (new Set(rows.map((c) => c.usage)).size > 1)
    throw new CustomError(`Kiosk PC ${ip} is set up for more than one weighbridge`, 409)

  return rows[0]
}
