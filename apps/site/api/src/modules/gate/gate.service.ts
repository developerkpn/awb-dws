import { CustomError } from '@awb/server-core'
import { loadControllers } from '../../config/controllers'
import { requestOpen, requestSiren, stationAt } from '../../devices'
import repository from './gate.repository'
import type {
  ControllerConfig,
  GateHandlers,
  GateTapInput,
  GateTapResult,
} from '../../types/controller'

const PRE_WB_USAGE = 'PRE_WB'

function isWbStage(stageCode: string, stageType: string): boolean {
  const code = stageCode.trim().toLowerCase()

  return code === 'wb_in' || code === 'wb_out' || stageType.trim().toLowerCase() === 'weighbridge'
}

/** WB IN is tapped on side A, WB OUT on side B. */
function tapInSide(stageCode: string): string {
  return stageCode.trim().toLowerCase() === 'wb_out' ? 'side_b' : 'side_a'
}

async function handleTap({
  controllers,
  cardNumber,
  source,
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
    const barrier = controllers.find((c) => c.isWbController)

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

    const command = open()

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
    ? controllers.find(
        (c) => c.isWbController && c.usage?.startsWith('WB') && c.wbSide === tapInSide(stageCode),
      )
    : controllers.find((c) => !c.isWbController)

  const context = {
    registrationId: registration.id,
    stageCode,
  }

  if (!controller) {
    const message = wbStage
      ? `This controller is not the tap-in side for stage ${stageCode}.`
      : `Stage ${stageCode} is not tapped at a weighbridge controller.`

    return reply('rejected', message, context)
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
  })

  if (!wbStage)
    return reply('recorded', 'Station tap recorded.', {
      ...context,
      controller,
    })

  const command = open()

  return reply('opened', `Tap recorded; barrier ${command}.`, {
    ...context,
    controller,
    command,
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
  onEvent: recordEvent,
}

export default {
  /** POST /gate/tap: the controller is the caller's IP; a running board also sends the open itself. */
  async tapOverHttp(ip: string, cardNumber: string): Promise<GateTapResult> {
    const station = stationAt(ip)

    if (station) return station.handleTap(cardNumber, 'gate_api')

    const [first, ...rest] = (await loadControllers()).filter((c) => c.host === ip)

    if (!first) throw new CustomError(`Unknown controller IP: ${ip}`, 403)

    return handleTap({
      controllers: [first, ...rest],
      cardNumber,
      source: 'gate_api',
      open: () => 'not_connected',
    })
  },

  open(controllerId: number) {
    return {
      result: requestOpen(controllerId),
    }
  },

  siren(controllerId: number, seconds: number) {
    return {
      result: requestSiren(controllerId, seconds),
    }
  },
}
