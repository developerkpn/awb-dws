import { CustomError, NotFoundError } from '@awb/server-core'
import {
  isUnmannedWeighbridge,
  kioskPcAt,
  kioskReaderAt,
  loadControllers,
} from '../../config/controllers'
import { requestOpen, requestSiren, stationAt, stationFor } from '../../devices'
import cctvService from '../cctv/cctv.service'
import journeyService from '../journey/journey.service'
import laneService from '../weighbridge/lane.service'
import repository from './gate.repository'
import type {
  ControllerConfig,
  GateHandlers,
  GateTapInput,
  GateTapResult,
  KioskTapInput,
} from '../../types/controller'
import type { LaneTapResult } from '../../types/lane'
import { stageCodesForStation } from '../../lib/flow-helpers'
import { serialByKey } from '../../lib/serial'

const PRE_WB_USAGE = 'PRE_WB'

function isWbStage(stageCode: string, stageType: string): boolean {
  const code = stageCode.trim().toLowerCase()

  return code === 'wb_in' || code === 'wb_out' || stageType.trim().toLowerCase() === 'weighbridge'
}

/** WB IN is tapped on side A, WB OUT on side B. */
function tapInSide(stageCode: string): string {
  return stageCode.trim().toLowerCase() === 'wb_out' ? 'side_b' : 'side_a'
}

// Controllers are served by one API process (CONTROLLERS_ENABLED), so a queue in memory is enough.
const oneAtATime = serialByKey()

/** Of several matching rows on one board, the one whose gate_config.reader is the tapped reader. */
function preferReader(rows: ControllerConfig[], reader: number | null) {
  return rows.find((c) => reader !== null && c.gate.reader === reader) ?? rows[0]
}

async function decideTap({
  controllers,
  cardNumber,
  source,
  reader,
  open,
}: GateTapInput): Promise<GateTapResult> {
  const first = controllers[0]

  const reply = (
    outcome: GateTapResult['outcome'],
    message: string,
    extra: Partial<GateTapResult> = {},
  ): GateTapResult => ({
    outcome,
    message,
    controller: first,
    command: null,
    ...extra,
  })

  if (controllers.every((c) => c.usage === PRE_WB_USAGE)) {
    return reply('ignored', 'Pra-WB taps are not handled by this service yet.')
  }

  if (await repository.findBypassCard(cardNumber)) {
    // A bypass card has no stage, so the reader number (gate_config.reader) picks the side.
    const barrier = preferReader(
      controllers.filter((c) => c.isWbController),
      reader,
    )

    if (!barrier) {
      await repository.logBypassTap({
        cardNumber,
        wbUsage: first.usage ?? '',
        wbSide: first.wbSide,
        controllerIp: first.host,
        result: 'not_applicable',
      })

      return reply('ignored', 'Bypass card at a controller without a barrier: nothing done.')
    }

    const command = open(barrier)

    await repository.logBypassTap({
      cardNumber,
      wbUsage: barrier.usage ?? '',
      wbSide: barrier.wbSide,
      controllerIp: barrier.host,
      result: command,
    })

    return reply('bypass', `Bypass card: barrier ${command}.`, {
      controller: barrier,
      command,
    })
  }

  const registration = await repository.findActiveRegistration(cardNumber)

  if (!registration) return reply('rejected', 'No active registration for this card.')

  const { stageCode } = registration
  const wbStage = isWbStage(stageCode, registration.stage.stageType)

  const controller: ControllerConfig | undefined = wbStage
    ? preferReader(
        controllers.filter(
          (c) => c.isWbController && c.usage?.startsWith('WB') && c.wbSide === tapInSide(stageCode),
        ),
        reader,
      )
    : controllers.find(
        (c) =>
          !c.isWbController &&
          stageCodesForStation(c.usage?.toLowerCase() ?? '').includes(stageCode.toLowerCase()),
      )

  const context = {
    registrationId: registration.id,
    stageCode,
  }

  if (!controller) {
    const message = wbStage
      ? `This controller is not the tap-in side for stage ${stageCode}.`
      : `This reader is not the ${stageCode} station (station usage must be the stage code, or loading for unloading).`

    return reply('rejected', message, context)
  }

  const tapData = {
    registrationId: registration.id,
    flowCode: registration.flowCode,
    stageCode,
    cycleCount: registration.cycleCount,
    retryCounter: registration.retryCounter,
    cardNumber,
    tapSource: source,
  }

  if (!wbStage) {
    await repository.recordTap({
      ...tapData,
      tapType: 'STATION',
      controllerUsage: null,
    })

    return reply('recorded', 'Station tap recorded.', {
      ...context,
      controller,
    })
  }

  const weighbridge = controller.usage ?? ''

  const openBarrier = async () => {
    await repository.recordTap({
      ...tapData,
      tapType: 'IN',
      controllerUsage: weighbridge,
    })

    const command = open(controller)

    void cctvService.onWbTap(registration.id, stageCode, weighbridge, controller.id)

    return reply('opened', `Tap recorded; barrier ${command}.`, {
      ...context,
      controller,
      command,
    })
  }

  // An unmanned lane lets one truck onto the bridge at a time; a refused truck stays behind a closed barrier.
  if (await isUnmannedWeighbridge(weighbridge)) {
    const lane = await laneService.enter(weighbridge, cardNumber)

    if (!lane.ok)
      return reply('rejected', lane.message, {
        ...context,
        controller,
      })

    return openBarrier()
  }

  // Taps on one weighbridge run one after another, so two trucks tapping at once cannot both get in.
  return oneAtATime(weighbridge, async () => {
    const onScale = (await repository.findTrucksOnWeighbridges()).find(
      (truck) => truck.usage === weighbridge && truck.registrationId !== registration.id,
    )

    if (onScale)
      return reply(
        'rejected',
        `${weighbridge} is taken by ${onScale.plateNumber} (${onScale.registrationNumber}); tap again once it has been weighed.`,
        {
          ...context,
          controller,
        },
      )

    return openBarrier()
  })
}

/** Every tap of a card that belongs to a truck is logged on its journey, opened or refused. */
async function handleTap(input: GateTapInput): Promise<GateTapResult> {
  const result = await decideTap(input)

  if (result.outcome === 'rejected')
    recordEvent({
      controller: result.controller,
      eventType: 'tap_rejected',
      detail: `card ${input.cardNumber}, reader ${input.reader ?? '-'}: ${result.message}`,
    })

  if (result.registrationId)
    await journeyService.record({
      registrationId: result.registrationId,
      event: 'TAP',
      source: 'CONTROLLER',
      actor: result.controller.host,
      cardNumber: input.cardNumber,
      weighbridge: result.controller.isWbController ? result.controller.usage : null,
      message: result.message,
      detail: {
        outcome: result.outcome,
        command: result.command,
        usage: result.controller.usage,
        side: result.controller.wbSide,
        tapSource: input.source,
      },
    })

  return result
}

/** Kiosk reader of a WB lane: the tap goes to the lane session. */
async function handleKioskTap({
  controller,
  cardNumber,
  reader,
}: KioskTapInput): Promise<LaneTapResult> {
  const result = await laneService.tap({
    lane: controller.usage ?? '',
    cardNumber,
    reader,
  })

  if (!result.ok)
    recordEvent({
      controller,
      eventType: 'kiosk_tap_rejected',
      detail: `card ${cardNumber}: ${result.message}`,
    })

  if (result.registrationId)
    await journeyService.record({
      registrationId: result.registrationId,
      event: 'KIOSK_TAP',
      source: 'KIOSK',
      actor: controller.host,
      cardNumber,
      weighbridge: result.lane,
      message: result.message,
      detail: {
        reader,
        ok: result.ok,
        phase: result.phase,
        weighingNumber: result.weighingNumber ?? null,
      },
    })

  return result
}

function recordEvent({ controller, eventType, detail }: Parameters<GateHandlers['onEvent']>[0]) {
  console.log(
    `[controller ${controller.host}:${controller.port}] ${eventType}${detail ? `: ${detail}` : ''}`,
  )

  repository
    .logControllerEvent({
      controllerIp: controller.host,
      controllerPort: controller.port,
      eventType,
      detail,
    })
    .catch((err: unknown) => console.error('controller event not saved', err))
}

export const gateHandlers: GateHandlers = {
  onTap: handleTap,
  onKioskTap: handleKioskTap,
  onEvent: recordEvent,
}

export default {
  /** POST /gate/tap: the caller's IP is a kiosk PC or a controller; a running board also sends the open itself. */
  async tapOverHttp(
    ip: string,
    cardNumber: string,
    reader?: number,
  ): Promise<{ gate: GateTapResult } | { lane: LaneTapResult; controller: ControllerConfig }> {
    const all = await loadControllers()
    const kioskPc = reader === undefined ? kioskPcAt(all, ip) : undefined

    if (kioskPc) {
      const input = {
        controller: kioskPc,
        cardNumber,
        reader: 'both',
      } as const

      const running = stationFor(kioskPc.id)

      return {
        lane: running
          ? await running.handleKioskTap(input.controller, cardNumber, input.reader)
          : await handleKioskTap(input),
        controller: kioskPc,
      }
    }

    const station = stationAt(ip)
    const [first, ...rest] = station?.controllers ?? all.filter((c) => c.host === ip)

    if (!first) throw new CustomError(`Unknown controller IP: ${ip}`, 403)

    const kiosk = reader === undefined ? undefined : kioskReaderAt([first, ...rest], reader)

    if (kiosk) {
      const lane = station
        ? await station.handleKioskTap(kiosk.controller, cardNumber, kiosk.kind)
        : await handleKioskTap({
            controller: kiosk.controller,
            cardNumber,
            reader: kiosk.kind,
          })

      return {
        lane,
        controller: kiosk.controller,
      }
    }

    if (station)
      return {
        gate: await station.handleTap(cardNumber, 'gate_api', reader ?? null),
      }

    return {
      gate: await handleTap({
        controllers: [first, ...rest],
        cardNumber,
        source: 'gate_api',
        reader: reader ?? null,
        open: () => 'not_connected',
      }),
    }
  },

  /** A barrier opened by hand from the console; logged as `manual_open` with who and why. */
  async openByHand(controllerId: number, reason: string, username: string) {
    const controller = (await loadControllers()).find((c) => c.id === controllerId)

    if (!controller) throw new NotFoundError('Controller not found')

    const result = requestOpen(controllerId)

    await repository.logControllerEvent({
      controllerIp: controller.host,
      controllerPort: controller.port,
      eventType: 'manual_open',
      detail: `${username}: ${reason} (${result})`,
    })

    return { result }
  },

  siren(controllerId: number, seconds: number) {
    return {
      result: requestSiren(controllerId, seconds),
    }
  },
}
