import { prisma } from '../../config/prisma'
import type { Prisma } from '../../generated/prisma/client'
import type { CctvGateType, CctvRegistration, CctvSeverity } from '../../types/cctv'

export const CCTV_REGISTRATION_SELECT = {
  id: true,
  number: true,
  status: true,
  flowCode: true,
  stageCode: true,
  cycleCount: true,
  retryCounter: true,
  plateNumber: true,
  licenseNumber: true,
  driverName: true,
  cctvValidation: true,
  cctvValidationOut: true,
  cctvOverrideApproved: true,
  dos: {
    select: { commodityCode: true },
    orderBy: { lineNumber: 'asc' },
    take: 1,
  },
} satisfies Prisma.RegistrationSelect

export default {
  registration(id: string) {
    return prisma.registration.findUnique({
      where: { id },
      select: CCTV_REGISTRATION_SELECT,
    })
  },
  /** Camera rows of one bridge, newest first, so a stray duplicate per side loses. */
  camerasOf(usage: string) {
    return prisma.controller.findMany({
      where: {
        usage,
        isActive: true,
        cctvIp: { not: null },
      },
      orderBy: { updatedAt: 'desc' },
    })
  },
  controller(id: number) {
    return prisma.controller.findUnique({
      where: { id },
    })
  },
  /** Active controllers of a bridge on one side, for opening its barrier. */
  barriersOf(usage: string, wbSide: string) {
    return prisma.controller.findMany({
      where: {
        usage,
        wbSide,
        isActive: true,
        isWbController: true,
      },
      select: { id: true },
    })
  },
  createLog(data: Prisma.CctvLogUncheckedCreateInput) {
    return prisma.cctvLog.create({ data })
  },
  updateLog(id: string, data: Prisma.CctvLogUncheckedUpdateInput) {
    return prisma.cctvLog.update({
      where: { id },
      data,
    })
  },
  /** The latest log per camera side for this visit of the stage, newest first. */
  async currentLogs(registration: CctvRegistration, gateType: CctvGateType, running = false) {
    const rows = await prisma.cctvLog.findMany({
      where: {
        registrationId: registration.id,
        gateType,
        cycleCount: registration.cycleCount,
        retryCounter: registration.retryCounter,
        ...(running ? { sessionStatus: 'running' } : {}),
      },
      orderBy: { sessionStartedAt: 'desc' },
    })

    const seen = new Set<string>()

    return rows.filter((row) => {
      const key = row.wbSide ?? row.id

      if (seen.has(key)) return false

      seen.add(key)

      return true
    })
  },
  /** The bridge the truck tapped into for its current WB stage. */
  async tappedBridge(registration: CctvRegistration) {
    const tap = await prisma.tapRecord.findFirst({
      where: {
        registrationId: registration.id,
        stageCode: registration.stageCode,
        cycleCount: registration.cycleCount,
        tapType: 'IN',
        controllerUsage: { not: null },
      },
      orderBy: { tappedAt: 'desc' },
      select: { controllerUsage: true },
    })

    return tap?.controllerUsage ?? null
  },
  otherRunningOnPort(port: number, exceptId: string) {
    return prisma.cctvLog.count({
      where: {
        streamPort: port,
        sessionStatus: 'running',
        id: { not: exceptId },
      },
    })
  },
  async runningPorts() {
    const rows = await prisma.cctvLog.findMany({
      where: {
        sessionStatus: 'running',
        streamPort: { not: null },
      },
      select: { streamPort: true },
    })

    return new Set(rows.flatMap((row) => (row.streamPort ? [row.streamPort] : [])))
  },
  async configuredPorts() {
    const rows = await prisma.controller.findMany({
      where: {
        cctvStreamPort: { not: null },
      },
      select: { cctvStreamPort: true },
    })

    return new Set(rows.flatMap((row) => (row.cctvStreamPort ? [row.cctvStreamPort] : [])))
  },
  closeRunningOnPort(port: number, before: Date) {
    return prisma.cctvLog.updateMany({
      where: {
        streamPort: port,
        sessionStatus: 'running',
        sessionStartedAt: { lt: before },
      },
      data: {
        sessionStatus: 'completed',
        sessionStoppedAt: before,
        errorMessage: 'Replaced by a newer session on this bridge.',
      },
    })
  },
  /** Ports the stream proxy may reach: those configured on a controller or used by a running session. */
  async knownPorts() {
    const [configured, running] = await Promise.all([this.configuredPorts(), this.runningPorts()])

    return new Set([...running, ...configured])
  },
  setResult(
    registrationId: string,
    gateType: CctvGateType,
    valid: boolean,
    severity: CctvSeverity | null,
    clearOverride: boolean,
  ) {
    return prisma.registration.update({
      where: { id: registrationId },
      data: {
        ...(gateType === 'OUT' ? { cctvValidationOut: valid } : { cctvValidation: valid }),
        cctvFailureSeverity: severity,
        ...(clearOverride
          ? {
              cctvOverrideApproved: false,
              cctvOverrideApprovedAt: null,
              cctvOverrideApprovedBy: null,
              cctvOverrideNotes: null,
            }
          : {}),
      },
    })
  },
  flagDriver(registration: CctvRegistration, gateType: CctvGateType) {
    if (!registration.licenseNumber) return null

    return prisma.driverInfraction.create({
      data: {
        registrationId: registration.id,
        licenseNumber: registration.licenseNumber,
        driverName: registration.driverName ?? '',
        plateNumber: registration.plateNumber,
        gateType,
        status: 'flagged',
        remarks: 'CCTV tidak valid saat timbang.',
      },
    })
  },
}
