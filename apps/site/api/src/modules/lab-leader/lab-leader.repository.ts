import { prisma } from '../../config/prisma'

export default {
  findHeldAtLab(commodityCode?: string) {
    return prisma.registration.findMany({
      where: {
        registStatus: 'on_hold',
        holdStage: {
          stageCode: 'lab',
        },
        ...(commodityCode
          ? {
              OR: [
                {
                  commodity: {
                    code: commodityCode.toUpperCase(),
                  },
                },
                {
                  flow: {
                    commodity: {
                      code: commodityCode.toUpperCase(),
                    },
                  },
                },
              ],
            }
          : {}),
      },
      include: {
        commodity: true,
        holdStage: true,
        flow: {
          include: {
            commodity: true,
          },
        },
        submissions: {
          where: { status: 'hold' },
          orderBy: { submittedAt: 'desc' },
        },
        photos: {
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
              OR: [
                {
                  commodity: {
                    code: commodityCode.toUpperCase(),
                  },
                },
                {
                  flow: {
                    commodity: {
                      code: commodityCode.toUpperCase(),
                    },
                  },
                },
              ],
            },
          }
        : undefined,
      include: {
        registration: {
          include: {
            commodity: true,
            flow: {
              include: {
                commodity: true,
              },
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
        commodity: true,
        flow: {
          include: {
            commodity: true,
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
