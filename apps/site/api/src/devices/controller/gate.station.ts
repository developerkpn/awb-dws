import { BarrierAutoClose } from './barrier-auto-close'
import { ControllerConnection } from './controller.connection'
import type {
  BarrierAction,
  ControllerBoard,
  ControllerConfig,
  ControllerMessage,
  GateCommandResult,
  GateHandlers,
  GateTapResult,
  TapSource,
} from '../../types/controller'

const TAP_DEBOUNCE_MS = 3_000
const BUZZER_MS = 5_000
const BUZZER_OUTPUT = 4

/** One controller board: its connection, card taps, barrier auto-close and buzzer. */
export class GateStation {
  readonly connection: ControllerConnection
  private readonly autoClose: BarrierAutoClose | null
  private readonly barrier: ControllerConfig | null
  private lastTap = {
    cardNumber: '',
    at: 0,
  }
  private buzzerTimer: NodeJS.Timeout | null = null
  private tickTimer: NodeJS.Timeout | null = null

  constructor(
    readonly controllers: ControllerBoard,
    private readonly handlers: GateHandlers,
  ) {
    this.barrier = controllers.find((c) => c.isWbController) ?? null

    this.connection = new ControllerConnection(
      controllers[0].host,
      controllers[0].port,
      (this.barrier ?? controllers[0]).gate.terminator,
    )

    this.autoClose =
      this.barrier && this.barrier.sensorCount >= 1 ? new BarrierAutoClose(this.barrier.gate) : null
  }

  start(): void {
    this.connection.on('message', (message) => this.onMessage(message))

    this.connection.on('status', (status) =>
      this.handlers.onEvent({
        controller: this.controllers[0],
        eventType: status,
      }),
    )

    this.connection.start()

    this.tickTimer = setInterval(
      () => this.runActions(this.autoClose?.tick(Date.now()) ?? []),
      1_000,
    )
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer)

    if (this.buzzerTimer) clearTimeout(this.buzzerTimer)

    this.connection.stop()
  }

  async handleTap(cardNumber: string, source: TapSource): Promise<GateTapResult> {
    const result = await this.handlers.onTap({
      controllers: this.controllers,
      cardNumber,
      source,
      open: () => this.open(),
    })

    if (result.outcome === 'rejected' && result.controller.isWbController) this.sound(BUZZER_MS)

    return result
  }

  /** Opens the barrier (relay 1) and starts auto-close. Only WB controllers have a barrier. */
  open(): GateCommandResult {
    if (!this.barrier) return 'not_applicable'

    if (!this.connection.sendCommand(this.barrier.gate.openCmd)) return 'not_connected'

    this.runActions(this.autoClose?.noteOpened(Date.now()) ?? [])

    return 'sent'
  }

  /** Buzzer/siren on relay 4; a new request while it sounds extends it. Never OPEN4. */
  sound(durationMs: number): GateCommandResult {
    if (!this.barrier) return 'not_applicable'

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
      this.autoClose?.onInputs(message.inputs, Date.now())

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

    this.handleTap(message.cardNumber, 'controller').catch((err: unknown) => {
      const detail = err instanceof Error ? err.message : String(err)

      this.handlers.onEvent({
        controller: this.controllers[0],
        eventType: 'tap_error',
        detail,
      })
    })
  }

  private runActions(actions: BarrierAction[]): void {
    const controller = this.barrier ?? this.controllers[0]

    for (const action of actions) {
      if ('send' in action) {
        const sent = this.connection.sendCommand(action.send)

        if (!sent && action.send === controller.gate.closeCmd) {
          this.autoClose?.noteCloseFailed(Date.now())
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
