import { EventEmitter } from 'node:events'
import { Socket } from 'node:net'
import { buildCommand, ControllerFrameReader } from './controller.protocol'
import type { ControllerConnectionEvents, ControllerStatus } from '../../types/controller'

const PING_IDLE_MS = 25_000
const DEAD_IDLE_MS = 60_000
const FIRST_BACKOFF_MS = 3_000
const MAX_BACKOFF_MS = 60_000

/** The one TCP client a controller accepts; keep-alive and reconnect follow docs/design/protokol-controller.md. */
export class ControllerConnection extends EventEmitter<ControllerConnectionEvents> {
  status: ControllerStatus = 'disconnected'
  lastError: string | null = null
  private socket: Socket | null = null
  private reader = new ControllerFrameReader()
  private backoffMs = FIRST_BACKOFF_MS
  private reconnectTimer: NodeJS.Timeout | null = null
  private idleTimer: NodeJS.Timeout | null = null
  private lastDataAt = 0
  private lastPingAt = 0
  private stopped = false

  constructor(
    readonly host: string,
    readonly port: number,
    private readonly terminator: string,
  ) {
    super()
  }

  start(): void {
    this.stopped = false
    this.connect()
  }

  stop(): void {
    this.stopped = true

    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)

    if (this.idleTimer) clearInterval(this.idleTimer)

    this.socket?.destroy()
  }

  /** Writes one framed command; false when the controller is not connected. */
  sendCommand(command: string): boolean {
    if (this.status !== 'connected' || !this.socket) return false

    this.socket.write(buildCommand(command, this.terminator), 'latin1')

    return true
  }

  private connect(): void {
    this.setStatus('connecting')
    this.reader = new ControllerFrameReader()
    const socket = new Socket()

    this.socket = socket
    socket.setKeepAlive(true)

    socket.on('connect', () => {
      this.backoffMs = FIRST_BACKOFF_MS
      this.lastError = null
      this.lastDataAt = Date.now()
      this.setStatus('connected')
      this.sendCommand('PING')
      this.idleTimer = setInterval(() => this.checkIdle(), 1_000)
    })

    socket.on('data', (chunk) => {
      this.lastDataAt = Date.now()

      for (const message of this.reader.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))) {
        this.emit('message', message)
      }
    })

    socket.on('error', (err) => {
      this.lastError = err.message // 'close' follows and schedules the reconnect
    })

    socket.on('close', () => {
      if (this.idleTimer) clearInterval(this.idleTimer)

      this.idleTimer = null
      this.setStatus('disconnected')
      this.scheduleReconnect()
    })

    socket.connect(this.port, this.host)
  }

  private checkIdle(): void {
    const now = Date.now()
    const idle = now - this.lastDataAt

    if (idle >= DEAD_IDLE_MS) {
      this.lastError = 'no data for 60s'
      this.socket?.destroy()

      return
    }

    if (idle >= PING_IDLE_MS && now - this.lastPingAt >= PING_IDLE_MS) {
      this.lastPingAt = now
      this.sendCommand('PING')
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped) return

    const delay = this.backoffMs

    this.backoffMs = Math.min(MAX_BACKOFF_MS, this.backoffMs * 2)
    this.reconnectTimer = setTimeout(() => this.connect(), delay)
  }

  private setStatus(status: ControllerStatus): void {
    if (this.status === status) return

    this.status = status
    this.emit('status', status)
  }
}
