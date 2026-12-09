import { prisma } from '../../config/prisma'

export default {
  findUserByUsername(username: string) {
    return prisma.user.findUnique({
      where: { username },
      include: {
        userRoles: {
          include: {
            role: true,
          },
        },
      },
    })
  },

  findTokenWithUser(tokenHash: string) {
    return prisma.authToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            userRoles: {
              include: {
                role: true,
              },
            },
          },
        },
      },
    })
  },

  createToken(userId: string, tokenHash: string) {
    return prisma.authToken.create({
      data: {
        userId,
        tokenHash,
        lastUsedAt: new Date(),
      },
    })
  },

  touchToken(tokenId: string) {
    return prisma.authToken.update({
      where: { id: tokenId },
      data: {
        lastUsedAt: new Date(),
      },
    })
  },

  recordLogin(userId: string, username: string) {
    return prisma.user.update({
      where: { id: userId },
      data: {
        lastLoginAt: new Date(),
        updatedBy: username,
      },
    })
  },
}
