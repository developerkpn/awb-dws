import { BarrierAutoClose } from './barrier-auto-close'
import { ControllerConnection } from './controller.connection'
import type {
  BarrierAction,
  BarrierSlot as Barrier,
  ControllerBoard,
  ControllerConfig,
  ControllerMessage,
  ControllerStatus,
  GateCommandResult,
  GateHandlers,
  GateTapResult,
  TapSource,
} from '../../types/controller'
import { kioskReaderAt } from '../../config/controllers'
import type { KioskReader, LaneTapResult } from '../../types/lane'

const TAP_DEBOUNCE_MS = 3_000

/** Two WB rows on one board must not share sensors, barrier commands or the traffic light. */
function sharesIo(a: ControllerConfig, b: ControllerConfig): boolean {
  const light = (c: ControllerConfig) =>
    c.gate.trafficOutput === null
      ? null
      : c.gate.trafficMode === 'toggle'
        ? c.gate.trafficToggleCmd
        : `OUT${c.gate.trafficOutput}`

  return (
    a.gate.trackedInputs.some((input) => b.gate.trackedInputs.includes(input)) ||
    [a.gate.openCmd, a.gate.closeCmd].some((cmd) =>
      [b.gate.openCmd, b.gate.closeCmd].includes(cmd),
    ) ||
    (light(a) !== null && light(a) === light(b))
  )
}

const BUZZER_MS = 5_000
const BUZZER_OUTPUT = 4

/** One controller board: its connection, card taps, barrier auto-close and buzzer. */
export class GateStation {
  readonly connection: ControllerConnection
  /** Barrier per WB row id; rows with the same open command share one barrier (and its auto-close). */
  private readonly barriers = new Map<number, Barrier>()
  /** Rows that clash with another row on sensors or light but open their own arm: no auto-close. */
  private readonly unmanaged = new Set<Barrier>()
  private lastTap = {
    cardNumber: '',
    at: 0,
  }
  private readonly conflicts: string[] = []
  private buzzerTimer: NodeJS.Timeout | null = null
  private tickTimer: NodeJS.Timeout | null = null

  constructor(
    readonly controllers: ControllerBoard,
    private readonly handlers: GateHandlers,
  ) {
    for (const config of controllers.filter((c) => c.isWbController)) {
      const clash = [...this.barriers.values()].find((b) => sharesIo(b.config, config))

      if (clash && clash.config.gate.openCmd === config.gate.openCmd) {
        this.barriers.set(config.id, clash)
        continue
      }

      const barrier: Barrier = {
        config,
        autoClose: config.sensorCount >= 1 && !clash ? new BarrierAutoClose(config.gate) : null,
      }

      if (clash) {
        this.unmanaged.add(barrier)

        this.conflicts.push(
          `${config.wbSide} shares inputs or light with ${clash.config.wbSide}: no auto-close`,
        )
      }

      this.barriers.set(config.id, barrier)
    }

    const first = this.firstBarrier()

    this.connection = new ControllerConnection(
      controllers[0].host,
      controllers[0].port,
      (first ?? controllers[0]).gate.terminator,
    )
  }

  private firstBarrier(): ControllerConfig | null {
    return this.barriers.values().next().value?.config ?? null
  }

  start(): void {
    this.connection.on('message', (message) => this.onMessage(message))

    // A drop and a failed connect are told apart here, so health counts do not depend on event order.
    let previous: ControllerStatus = 'disconnected'
    // Retries are frequent, so one outage is recorded once instead of filling the table.
    let failed = false

    this.connection.on('status', (status) => {
      const eventType =
        status === 'disconnected' && previous === 'connected'
          ? 'connection_lost'
          : status === 'disconnected' && previous === 'connecting'
            ? 'connect_failed'
            : status

      previous = status

      const repeated = failed && status !== 'connected'

      if (eventType === 'connect_failed') failed = true

      if (status === 'connected') failed = false

      if (repeated) return

      this.handlers.onEvent({
        controller: this.controllers[0],
        eventType,
      })
    })

    this.connection.start()

    for (const detail of this.conflicts)
      this.handlers.onEvent({
        controller: this.controllers[0],
        eventType: 'config_conflict',
        detail,
      })

    this.tickTimer = setInterval(() => {
      for (const barrier of new Set(this.barriers.values()))
        this.runActions(barrier.config, barrier.autoClose?.tick(Date.now()) ?? [])
    }, 1_000)
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer)

    if (this.buzzerTimer) clearTimeout(this.buzzerTimer)

    this.connection.stop()
  }

  async handleTap(
    cardNumber: string,
    source: TapSource,
    reader: number | null = null,
  ): Promise<GateTapResult> {
    const result = await this.handlers.onTap({
      controllers: this.controllers,
      cardNumber,
      source,
      reader,
      open: (controller) => this.open(controller?.id),
    })

    if (result.outcome === 'rejected' && result.controller.isWbController) this.sound(BUZZER_MS)

    return result
  }

  /** Tap on a lane's kiosk reader (data or capture) of the unmanned weighing; buzzes when refused. */
  async handleKioskTap(
    controller: ControllerConfig,
    cardNumber: string,
    reader: KioskReader,
  ): Promise<LaneTapResult> {
    const result = await this.handlers.onKioskTap({
      controller,
      cardNumber,
      reader,
    })

    if (!result.ok) this.sound(BUZZER_MS)

    return result
  }

  /** Opens one WB row's barrier and starts its auto-close; any other id opens the board's first WB row. */
  open(controllerId?: number): GateCommandResult {
    const barrier =
      (controllerId === undefined ? undefined : this.barriers.get(controllerId)) ??
      this.barriers.values().next().value

    if (!barrier) return 'not_applicable'

    if (!this.connection.sendCommand(barrier.config.gate.openCmd)) return 'not_connected'

    this.runActions(barrier.config, barrier.autoClose?.noteOpened(Date.now()) ?? [])

    if (this.unmanaged.has(barrier))
      this.handlers.onEvent({
        controller: barrier.config,
        eventType: 'barrier_no_autoclose',
        detail: 'gate_config clashes with another side on this board; close it by hand',
      })

    return 'sent'
  }

  /** Buzzer/siren on relay 4; a new request while it sounds extends it. Never OPEN4. */
  sound(durationMs: number): GateCommandResult {
    if (!this.firstBarrier()) return 'not_applicable'

    if (!this.connection.sendCommand(`OUT${BUZZER_OUTPUT}ON`)) return 'not_connected'

    if (this.buzzerTimer) clearTimeout(this.buzzerTimer)

    this.buzzerTimer = setTimeout(() => {
      this.buzzerTimer = null
      this.connection.sendCommand(`OUT${BUZZER_OUTPUT}OFF`)
    }, durationMs)

    return 'sent'
  }

  private onMessage(message: ControllerMessage): void {
    if (message.type === 'inputs') {
      for (const barrier of new Set(this.barriers.values()))
        barrier.autoClose?.onInputs(message.inputs, Date.now())

      return
    }

    if (message.type !== 'tap') return

    const now = Date.now()

    if (message.cardNumber === this.lastTap.cardNumber && now - this.lastTap.at < TAP_DEBOUNCE_MS) {
      return
    }

    this.lastTap = {
      cardNumber: message.cardNumber,
      at: now,
    }

    const kiosk = kioskReaderAt(this.controllers, message.reader)

    const handled = kiosk
      ? this.handleKioskTap(kiosk.controller, message.cardNumber, kiosk.kind)
      : this.handleTap(message.cardNumber, 'controller', message.reader)

    handled.catch((err: unknown) => {
      const detail = err instanceof Error ? err.message : String(err)

      this.handlers.onEvent({
        controller: this.controllers[0],
        eventType: 'tap_error',
        detail,
      })
    })
  }

  private runActions(controller: ControllerConfig, actions: BarrierAction[]): void {
    for (const action of actions) {
      if ('send' in action) {
        const sent = this.connection.sendCommand(action.send)

        if (!sent && action.send === controller.gate.closeCmd) {
          this.barriers.get(controller.id)?.autoClose?.noteCloseFailed(Date.now())
        }
      } else if ('alert' in action) {
        this.handlers.onEvent({
          controller,
          eventType: action.alert,
          detail: `open ${action.openSeconds}s, inputs ${JSON.stringify(action.inputs)}`,
        })
      } else if (action.level === 'warning') {
        this.handlers.onEvent({
          controller,
          eventType: 'barrier_warning',
          detail: action.log,
        })
      }
    }
  }
}
