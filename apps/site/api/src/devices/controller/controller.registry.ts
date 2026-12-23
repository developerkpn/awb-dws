import { GateStation } from './gate.station'
import type {
  ControllerBoard,
  ControllerConfig,
  ControllerStatus,
  GateCommandResult,
  GateHandlers,
} from '../../types/controller'

const stations = new Map<string, GateStation>()

/** Opens one connection per controller board (rows sharing a host:port share it). Returns a stop function. */
export function startControllers(configs: ControllerConfig[], handlers: GateHandlers): () => void {
  const boards = new Map<string, ControllerBoard>()

  for (const config of configs) {
    const key = `${config.host}:${config.port}`
    const board = boards.get(key)

    if (board) board.push(config)
    else boards.set(key, [config])
  }

  for (const [key, rows] of boards) {
    const station = new GateStation(rows, handlers)

    station.start()
    stations.set(key, station)
  }

  return () => {
    for (const station of stations.values()) station.stop()
    stations.clear()
  }
}

function stationOf(controllerId: number): GateStation | undefined {
  return [...stations.values()].find((s) => s.controllers.some((c) => c.id === controllerId))
}

/** Connection state per mst_controller id, for health checks and the device monitor (PRD UI-15). */
export function controllerStatuses(): Record<number, ControllerStatus> {
  const statuses: Record<number, ControllerStatus> = {}

  for (const station of stations.values()) {
    for (const controller of station.controllers)
      statuses[controller.id] = station.connection.status
  }

  return statuses
}

/** The running board at this IP, used by POST /gate/tap. */
export function stationAt(host: string): GateStation | undefined {
  return [...stations.values()].find((s) => s.controllers[0].host === host)
}

/** The running board of one mst_controller row. */
export const stationFor = (controllerId: number): GateStation | undefined => stationOf(controllerId)

/** Open from the app (operator or manager): same connection, auto-close runs as usual, no automatic retry. */
export function requestOpen(controllerId: number): GateCommandResult {
  return stationOf(controllerId)?.open(controllerId) ?? 'not_found'
}

export function requestSiren(controllerId: number, seconds: number): GateCommandResult {
  return stationOf(controllerId)?.sound(seconds * 1000) ?? 'not_found'
}
