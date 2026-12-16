import { prisma } from '../../config/prisma'

export default {
  /** Every registered device with its owner's roles, to pick who an alert reaches. */
  deviceTokens() {
    return prisma.fcmToken.findMany({
      select: {
        id: true,
        deviceToken: true,
        user: {
          select: {
            role: true,
            userRoles: {
              select: {
                role: {
                  select: { code: true },
                },
              },
            },
          },
        },
      },
    })
  },
  /** FCM answered UNREGISTERED: the app was uninstalled or its token replaced. */
  removeToken(id: string) {
    return prisma.fcmToken.deleteMany({
      where: { id },
    })
  },
}
