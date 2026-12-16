export {
  controllerStatuses,
  requestOpen,
  requestSiren,
  startControllers,
  stationAt,
} from './controller/controller.registry'
export type {
  ControllerConfig,
  ControllerStatus,
  GateCommandResult,
  GateTapResult,
} from '../types/controller'
export {
  clearReadings,
  currentReading,
  readSteadilySince,
  indicatorEvents,
  noteFrame,
  startIndicators,
} from './indicator'
