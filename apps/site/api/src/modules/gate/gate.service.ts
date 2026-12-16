import { CustomError, NotFoundError } from '@awb/server-core'
import { kioskReaderAt, loadControllers } from '../../config/controllers'
import { requestOpen, requestSiren, stationAt } from '../../devices'
import cctvService from '../cctv/cctv.service'
import laneService from '../weighbridge/lane.service'
import repository from './gate.repository'
import type {
  ControllerConfig,
  GateCommandResult,
  GateHandlers,
  GateTapInput,
  GateTapResult,
  KioskTapInput,
} from '../../types/controller'
import type { LaneTapResult } from '../../types/lane'
import { stageCodesForStation } from '../../lib/flow-helpers'

const PRE_WB_USAGE = 'PRE_WB'

function isWbStage(stageCode: string, stageType: string): boolean {
  const code = stageCode.trim().toLowerCase()

  return code === 'wb_in' || code === 'wb_out' || stageType.trim().toLowerCase() === 'weighbridge'
}

/** WB IN is tapped on side A, WB OUT on side B. */
function tapInSide(stageCode: string): string {
  return stageCode.trim().toLowerCase() === 'wb_out' ? 'side_b' : 'side_a'
}

/** A WB lane is unmanned when one of its rows on this board has a kiosk reader. */
function isUnmannedLane(controllers: ControllerConfig[], usage: string | null) {
  return controllers.some((c) => c.usage === usage && c.gate.kioskReader !== null)
}

/** Of several matching rows on one board, the one whose gate_config.reader is the tapped reader. */
function preferReader(rows: ControllerConfig[], reader: number | null) {
  return rows.find((c) => reader !== null && c.gate.reader === reader) ?? rows[0]
}

async function handleTap({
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

  // An unmanned lane lets one truck onto the bridge at a time; a refused truck stays behind a closed barrier.
  if (wbStage && isUnmannedLane(controllers, controller.usage)) {
    const lane = await laneService.enter(controller.usage ?? '', cardNumber)

    if (!lane.ok)
      return reply('rejected', lane.message, {
        ...context,
        controller,
      })
  }

  await repository.recordTap({
    registrationId: registration.id,
    flowCode: registration.flowCode,
    stageCode,
    tapType: wbStage ? 'IN' : 'STATION',
    cycleCount: registration.cycleCount,
    retryCounter: registration.retryCounter,
    cardNumber,
    tapSource: source,
    controllerUsage: wbStage ? controller.usage : null,
  })

  if (!wbStage)
    return reply('recorded', 'Station tap recorded.', {
      ...context,
      controller,
    })

  const command = open(controller)

  void cctvService.onWbTap(registration.id, stageCode, controller.usage ?? '', controller.id)

  return reply('opened', `Tap recorded; barrier ${command}.`, {
    ...context,
    controller,
    command,
  })
}

/** Kiosk reader of a WB lane: the tap goes to the lane session; the truck leaves by `exit_controller_id` if set. */
function handleKioskTap({
  controller,
  cardNumber,
  reader,
  open,
}: KioskTapInput): Promise<LaneTapResult> {
  const exitId = controller.gate.exitControllerId
  const release = (): GateCommandResult => (exitId ? requestOpen(exitId) : open())

  return laneService.tap({
    lane: controller.usage ?? '',
    cardNumber,
    reader,
    release,
  })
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
  /** POST /gate/tap: the controller is the caller's IP; a running board also sends the open itself. */
  async tapOverHttp(
    ip: string,
    cardNumber: string,
    reader?: number,
  ): Promise<{ gate: GateTapResult } | { lane: LaneTapResult; controller: ControllerConfig }> {
    const station = stationAt(ip)

    const [first, ...rest] =
      station?.controllers ?? (await loadControllers()).filter((c) => c.host === ip)

    if (!first) throw new CustomError(`Unknown controller IP: ${ip}`, 403)

    const kiosk = reader === undefined ? undefined : kioskReaderAt([first, ...rest], reader)

    if (kiosk) {
      const lane = station
        ? await station.handleKioskTap(kiosk.controller, cardNumber, kiosk.kind)
        : await handleKioskTap({
            controller: kiosk.controller,
            cardNumber,
            reader: kiosk.kind,
            open: () => 'not_connected',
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
