import { prisma } from '../../config/prisma'

export default {
  findControllers() {
    return prisma.controller.findMany({
      orderBy: [{ usage: 'asc' }, { controllerIp: 'asc' }],
    })
  },

  findControllerEventsSince(todayStart: Date) {
    return prisma.controllerEvent.findMany({
      where: {
        occurredAt: { gte: todayStart },
      },
      orderBy: { occurredAt: 'desc' },
    })
  },

  findLatestEventForController(controllerIp: string, controllerPort: number) {
    return prisma.controllerEvent.findFirst({
      where: {
        controllerIp,
        controllerPort,
      },
      orderBy: { occurredAt: 'desc' },
    })
  },

  findRunningCctvLogs() {
    return prisma.cctvLog.findMany({
      where: {
        sessionStatus: 'running',
        streamPort: { not: null },
      },
      include: {
        registration: {
          select: {
            id: true,
            plateNumber: true,
            number: true,
          },
        },
      },
      orderBy: { sessionStartedAt: 'desc' },
    })
  },
}
