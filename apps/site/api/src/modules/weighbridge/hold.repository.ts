import { prisma } from '../../config/prisma'
import type {
  WeighingHoldCheck,
  WeighingHoldCreate,
  WeighingHoldDecision,
} from '../../types/weighing'

export default {
  pendingOf(registrationId: string) {
    return prisma.weighingHold.findFirst({
      where: {
        registrationId,
        status: 'PENDING',
      },
      orderBy: { createdAt: 'desc' },
    })
  },

  ofManagerCheck(managerCheckId: string) {
    return prisma.weighingHold.findUnique({
      where: { managerCheckId },
    })
  },

  /** The hold and, when a manager may approve it, its pending manager check. */
  create(data: WeighingHoldCreate, check: WeighingHoldCheck | null) {
    return prisma.$transaction(async (tx) => {
      const managerCheck = check
        ? await tx.managerCheck.create({
            data: {
              ...check,
              registrationId: data.registrationId,
              isRandom: false,
              checkStatus: 'PENDING',
              notes: data.message.slice(0, 1000),
            },
            select: { id: true },
          })
        : null

      return tx.weighingHold.create({
        data: {
          ...data,
          managerCheckId: managerCheck?.id ?? null,
        },
      })
    })
  },

  /** Decides a pending hold and closes its manager check; false when it was already decided. */
  decide(id: string, decision: WeighingHoldDecision) {
    return prisma.$transaction(async (tx) => {
      const decidedAt = new Date()

      const { count } = await tx.weighingHold.updateMany({
        where: {
          id,
          status: 'PENDING',
        },
        data: {
          ...decision,
          decidedAt,
        },
      })

      if (count !== 1) return false

      const hold = await tx.weighingHold.findUniqueOrThrow({
        where: { id },
        select: { managerCheckId: true },
      })

      if (hold.managerCheckId)
        await tx.managerCheck.updateMany({
          where: {
            id: hold.managerCheckId,
            checkStatus: 'PENDING',
          },
          data: {
            checkStatus: decision.status === 'APPROVED' ? 'APPROVE' : 'REJECT',
            checkedAt: decidedAt,
            checkedBy: decision.decidedBy,
            ...(decision.notes ? { notes: decision.notes } : {}),
          },
        })

      return true
    })
  },

  /** An approval whose weight could not be saved goes back to waiting. */
  reopen(id: string) {
    return prisma.$transaction(async (tx) => {
      const hold = await tx.weighingHold.update({
        where: { id },
        data: {
          status: 'PENDING',
          decidedVia: null,
          decidedBy: null,
          decidedAt: null,
        },
        select: { managerCheckId: true },
      })

      if (hold.managerCheckId)
        await tx.managerCheck.update({
          where: { id: hold.managerCheckId },
          data: {
            checkStatus: 'PENDING',
            checkedAt: null,
            checkedBy: null,
          },
        })
    })
  },

  setWeighingNumber(id: string, weighingNumber: string) {
    return prisma.weighingHold.update({
      where: { id },
      data: { weighingNumber },
    })
  },

  /** A manager rejected a truck with no weight yet: it ends here and its card is free again. */
  rejectRegistration(registrationId: string, by: string) {
    return prisma.$transaction(async (tx) => {
      const registration = await tx.registration.update({
        where: { id: registrationId },
        data: {
          status: 'REJECTED',
          holdStageCode: null,
        },
        select: { cardNumber: true },
      })

      if (registration.cardNumber)
        await tx.rfidCard.updateMany({
          where: { cardNumber: registration.cardNumber },
          data: {
            status: 'available',
            updatedBy: by,
          },
        })
    })
  },

  securityCard(cardNumber: string) {
    return prisma.rfidCard.findFirst({
      where: {
        cardNumber,
        isSecurityCard: true,
      },
      select: {
        cardNumber: true,
        holderName: true,
      },
    })
  },
}
