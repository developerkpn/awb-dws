import { prisma } from '../../config/prisma'

export default {
  findHeldAtLab(commodityCode?: string) {
    return prisma.registration.findMany({
      where: {
        status: 'ON_HOLD',
        holdStageCode: 'lab',
        ...(commodityCode
          ? {
              dos: {
                some: {
                  commodityCode: commodityCode.toUpperCase(),
                },
              },
            }
          : {}),
      },
      include: {
        dos: {
          orderBy: { lineNumber: 'asc' },
        },
        holdStage: true,
        flow: true,
        submissions: {
          where: { status: 'hold' },
          orderBy: { submittedAt: 'desc' },
        },
        stagePhotos: {
          orderBy: { photoSequence: 'asc' },
        },
        labBeritaAcaras: true,
      },
    })
  },

  findHoldDecisions(commodityCode?: string, limit = 50) {
    return prisma.labHoldDecision.findMany({
      where: commodityCode
        ? {
            registration: {
              dos: {
                some: {
                  commodityCode: commodityCode.toUpperCase(),
                },
              },
            },
          }
        : undefined,
      include: {
        registration: {
          include: {
            dos: {
              orderBy: { lineNumber: 'asc' },
            },
          },
        },
      },
      orderBy: { decidedAt: 'desc' },
      take: limit,
    })
  },

  findRegistrationForBaPdf(registrationId: string) {
    return prisma.registration.findUnique({
      where: { id: registrationId },
      include: {
        dos: {
          orderBy: { lineNumber: 'asc' },
        },
        flow: {
          include: {
            stages: true,
          },
        },
        submissions: {
          orderBy: { submittedAt: 'desc' },
        },
        labBeritaAcaras: {
          orderBy: { createdAt: 'desc' },
        },
        labHoldDecisions: {
          orderBy: { decidedAt: 'desc' },
        },
      },
    })
  },

  upsertFcmToken(userId: string, deviceToken: string, platform = 'android') {
    return prisma.fcmToken.upsert({
      where: { deviceToken },
      create: {
        userId,
        deviceToken,
        platform,
      },
      update: {
        userId,
        platform,
      },
    })
  },
}
