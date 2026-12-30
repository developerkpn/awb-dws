export {
  controllerStatuses,
  requestOpen,
  requestSiren,
  startControllers,
  stationAt,
  stationFor,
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
  noteDamaged,
  noteFrame,
  readsEmpty,
  startIndicators,
} from './indicator'
