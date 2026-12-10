import type { BarrierAction, BarrierState, GateConfig } from '../../types/controller'

/**
 * Closes the barrier (relay 2) once the truck has passed; steps are in docs/design/protokol-controller.md.
 * Time-driven: call tick() about every second, onInputs() for every input or INFO message.
 */
export class BarrierAutoClose {
  private current: BarrierState = 'CLOSED_IDLE'
  private inputs: Record<number, boolean> = {}
  private armOpen: boolean | null = null
  private openedAt: number | null = null
  private allClearSince: number | null = null
  private closingSince: number | null = null
  private lastInfoPollAt: number | null = null
  private lastAlertAt: number | null = null
  private vehicleSeen = false
  private closeRetryPending = false
  private pending: BarrierAction[] = []

  constructor(private readonly config: GateConfig) {}

  get state(): BarrierState {
    return this.current
  }

  /** The barrier was just opened (tap, bypass card or open from the app). */
  noteOpened(now: number): BarrierAction[] {
    // Already open: the light is already on, and a second toggle would flip it off.
    const lightWasOff = this.current === 'CLOSED_IDLE' || this.current === 'CLOSING'

    this.current = 'OPEN_WAITING_VEHICLE'
    this.inputs = {}
    this.armOpen = null
    this.openedAt = now
    this.allClearSince = null
    this.closingSince = null
    this.lastInfoPollAt = null
    this.lastAlertAt = null
    this.vehicleSeen = false
    this.closeRetryPending = false
    this.pending = []

    return lightWasOff ? this.trafficAction(true) : []
  }

  /** The close command could not be written; retry on the next tick. */
  noteCloseFailed(now: number): void {
    this.current = 'ALL_CLEAR_HOLD'
    this.allClearSince ??= now
    this.closingSince = null
    this.closeRetryPending = true
  }

  onInputs(changes: Record<number, boolean>, now: number): void {
    if (this.current === 'CLOSED_IDLE') return

    let trackedRead = false
    let positionRead = false

    for (const [key, on] of Object.entries(changes)) {
      const input = Number(key)

      if (input === this.config.positionInput) {
        this.armOpen = on
        positionRead = true
      }

      if (this.config.trackedInputs.includes(input)) {
        this.inputs[input] = on
        trackedRead = true
      }
    }

    if (this.current === 'CLOSING') {
      if (positionRead && this.armOpen === false) {
        this.pending.push(...this.settleClosed())
      } else if (this.config.reopenOnObstacle && this.anyInputOn()) {
        this.pending.push(...this.reopen(now))
      }

      return
    }

    if (!trackedRead) return

    if (this.anyInputOn()) {
      this.current = 'VEHICLE_PRESENT'
      this.vehicleSeen = true
      this.allClearSince = null
      this.closeRetryPending = false

      return
    }

    if (this.current === 'VEHICLE_PRESENT' && this.isAllClear()) {
      this.current = 'ALL_CLEAR_HOLD'
      this.allClearSince = now
    }
  }

  tick(now: number): BarrierAction[] {
    const actions = this.pending

    this.pending = []

    if (this.current === 'CLOSED_IDLE') return actions

    if (this.current === 'CLOSING') return [...actions, ...this.tickClosing(now)]

    if (this.shouldClose(now)) return [...actions, ...this.closeSequence(now)]

    actions.push(...this.pollInfo(now))

    const openSeconds = this.openSeconds(now)

    const alertDue =
      this.lastAlertAt === null || now - this.lastAlertAt >= this.config.alertRepeatSeconds * 1000

    if (openSeconds >= this.config.maxOpenSeconds && !this.isAllClear() && alertDue) {
      this.lastAlertAt = now

      actions.push({
        alert: 'barrier_blocked',
        openSeconds,
        inputs: { ...this.inputs },
      })
    }

    return actions
  }

  private tickClosing(now: number): BarrierAction[] {
    const closingMs = this.closingSince === null ? 0 : Math.max(0, now - this.closingSince)
    const travelMs = this.config.closeTravelSeconds * 1000

    if (this.config.positionInput === null) {
      if (closingMs >= travelMs) return this.settleClosed()
    } else if (closingMs >= Math.max(travelMs * 3, 15_000)) {
      this.enterClosedIdle()

      return [
        {
          log: 'close_not_confirmed: arm position never read OFF',
          level: 'warning',
        },
      ]
    }

    return this.pollInfo(now)
  }

  private shouldClose(now: number): boolean {
    if (this.current === 'ALL_CLEAR_HOLD') {
      if (this.closeRetryPending) return true

      return (
        this.allClearSince !== null &&
        now - this.allClearSince >= this.config.allClearHoldSeconds * 1000 &&
        this.isAllClear()
      )
    }

    return (
      this.current === 'OPEN_WAITING_VEHICLE' &&
      !this.vehicleSeen &&
      this.openSeconds(now) >= this.config.maxOpenSeconds &&
      this.isAllClear()
    )
  }

  private closeSequence(now: number): BarrierAction[] {
    this.current = 'CLOSING'
    this.closingSince = now
    this.allClearSince = null
    this.lastInfoPollAt = null
    this.lastAlertAt = null
    this.closeRetryPending = false

    return [{ send: this.config.closeCmd }, ...this.trafficAction(false)]
  }

  private reopen(now: number): BarrierAction[] {
    this.current = 'VEHICLE_PRESENT'
    this.vehicleSeen = true
    this.openedAt = now
    this.allClearSince = null
    this.closingSince = null
    this.lastInfoPollAt = null
    this.lastAlertAt = null
    this.closeRetryPending = false

    return [
      { send: this.config.openCmd },
      ...this.trafficAction(true),
      {
        log: 'obstacle_during_close: reopening',
        level: 'warning',
      },
    ]
  }

  private trafficAction(on: boolean): BarrierAction[] {
    const output = this.config.trafficOutput

    if (output === null) return []

    if (this.config.trafficMode === 'toggle') return [{ send: this.config.trafficToggleCmd }]

    return [{ send: `OUT${output}${on ? 'ON' : 'OFF'}` }]
  }

  private settleClosed(): BarrierAction[] {
    this.enterClosedIdle()

    return [
      {
        log: 'barrier_closed',
        level: 'info',
      },
    ]
  }

  private enterClosedIdle(): void {
    this.current = 'CLOSED_IDLE'
    this.allClearSince = null
    this.closingSince = null
    this.lastInfoPollAt = null
    this.lastAlertAt = null
    this.closeRetryPending = false
  }

  private pollInfo(now: number): BarrierAction[] {
    if (this.config.infoCmd === '') return []

    const due =
      this.lastInfoPollAt === null ||
      now - this.lastInfoPollAt >= this.config.infoPollSeconds * 1000

    if (!due) return []

    this.lastInfoPollAt = now

    return [{ send: this.config.infoCmd }]
  }

  private anyInputOn(): boolean {
    return this.config.trackedInputs.some((input) => this.inputs[input] === true)
  }

  /** Unknown inputs count as not clear. */
  private isAllClear(): boolean {
    return this.config.trackedInputs.every((input) => this.inputs[input] === false)
  }

  private openSeconds(now: number): number {
    return this.openedAt === null ? 0 : Math.floor(Math.max(0, now - this.openedAt) / 1000)
  }
}
