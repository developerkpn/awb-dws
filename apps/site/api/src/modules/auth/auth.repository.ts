import { prisma } from '../../config/prisma'
import type { SessionKind } from '../../types/auth'

export default {
  findUser(username: string) {
    return prisma.user.findUnique({
      where: { username },
    })
  },
  findUserWithRoles(username: string) {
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
  setLanguage(id: string, language: string) {
    return prisma.user.update({
      where: { id },
      data: { language },
    })
  },
  createSession(userId: string, tokenHash: string, expiresAt: Date, kind: SessionKind) {
    return prisma.authSession.create({
      data: {
        userId,
        tokenHash,
        kind,
        expiresAt,
      },
    })
  },
  findSession(tokenHash: string) {
    return prisma.authSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    })
  },
  findSessionWithRoles(tokenHash: string) {
    return prisma.authSession.findUnique({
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
  updateUserLastLogin(id: string) {
    return prisma.user.update({
      where: { id },
      data: {
        lastLoginAt: new Date(),
      },
    })
  },
  touch(id: string) {
    return prisma.authSession.updateMany({
      where: { id },
      data: {
        lastSeenAt: new Date(),
      },
    })
  },
  removeSession(tokenHash: string) {
    return prisma.authSession.deleteMany({
      where: { tokenHash },
    })
  },
}
