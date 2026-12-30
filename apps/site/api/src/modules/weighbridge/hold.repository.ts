import { t } from '@awb/i18n'
import { CustomError } from '@awb/server-core'
import { prisma } from '../../config/prisma'
import type { Prisma } from '../../generated/prisma/client'
import type {
  WeighingHoldCheck,
  WeighingHoldCreate,
  WeighingHoldDecision,
} from '../../types/weighing'

/** The decided-by columns hold 100 characters; a user's or card holder's name can be longer. */
const nameOf = (by: string) => by.slice(0, 100)

export default {
  /** Part of ending a trip, whoever ends it: no held weight or manager check of it stays open. */
  async closeDecisions(
    tx: Prisma.TransactionClient,
    registrationId: string,
    ended: { via: 'CONSOLE' | 'MANAGER'; by: string; reason: string; at: Date },
  ) {
    await tx.weighingHold.updateMany({
      where: {
        registrationId,
        status: 'PENDING',
      },
      data: {
        status: 'CANCELLED',
        decidedVia: ended.via,
        decidedBy: nameOf(ended.by),
        decidedAt: ended.at,
        notes: ended.reason.slice(0, 1000),
      },
    })

    await tx.managerCheck.updateMany({
      where: {
        registrationId,
        checkStatus: 'PENDING',
      },
      data: {
        checkStatus: 'REJECT',
        checkedAt: ended.at,
        checkedBy: nameOf(ended.by),
        notes: `Truk dibatalkan: ${ended.reason}`.slice(0, 1000),
      },
    })
  },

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

  /** The hold and, when a manager may approve it, its pending manager check; refused for a truck that ended. */
  create(data: WeighingHoldCreate, check: WeighingHoldCheck | null) {
    return prisma.$transaction(async (tx) => {
      // Locks the registration, so a cancel closes this hold or stops it from being made.
      const { count } = await tx.registration.updateMany({
        where: {
          id: data.registrationId,
          status: {
            in: ['ACTIVE', 'ON_HOLD'],
          },
        },
        data: {
          updatedAt: new Date(),
        },
      })

      if (count !== 1) throw new CustomError(t('weighbridge.this_truck_was_already_cancelled'), 409)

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
          decidedBy: nameOf(decision.decidedBy),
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
            checkedBy: nameOf(decision.decidedBy),
            ...(decision.notes ? { notes: decision.notes } : {}),
          },
        })

      return true
    })
  },

  /** An approval whose weight could not be saved waits again, or closes when the truck was cancelled meanwhile. */
  reopen(id: string, registrationId: string) {
    return prisma.$transaction(async (tx) => {
      // Writing the registration first locks it, so a cancel runs wholly before or after this.
      const { count } = await tx.registration.updateMany({
        where: {
          id: registrationId,
          status: {
            in: ['ACTIVE', 'ON_HOLD'],
          },
        },
        data: {
          updatedAt: new Date(),
        },
      })

      const waits = count === 1

      const hold = await tx.weighingHold.update({
        where: { id },
        data: waits
          ? {
              status: 'PENDING',
              decidedVia: null,
              decidedBy: null,
              decidedAt: null,
            }
          : { status: 'CANCELLED' },
        select: { managerCheckId: true },
      })

      if (hold.managerCheckId)
        await tx.managerCheck.update({
          where: { id: hold.managerCheckId },
          data: waits
            ? {
                checkStatus: 'PENDING',
                checkedAt: null,
                checkedBy: null,
              }
            : { checkStatus: 'REJECT' },
        })
    })
  },

  setWeighingNumber(id: string, weighingNumber: string) {
    return prisma.weighingHold.update({
      where: { id },
      data: { weighingNumber },
    })
  },

  /** A manager rejected a truck with no weight yet: it ends here and its card is free again. False when it had ended. */
  rejectRegistration(registrationId: string, by: string) {
    return prisma.$transaction(async (tx) => {
      const { count } = await tx.registration.updateMany({
        where: {
          id: registrationId,
          status: {
            in: ['ACTIVE', 'ON_HOLD'],
          },
        },
        data: {
          status: 'REJECTED',
          holdStageCode: null,
        },
      })

      // Cancelled first: its card may already be with another truck.
      if (count !== 1) return false

      const registration = await tx.registration.findUniqueOrThrow({
        where: { id: registrationId },
        select: { cardNumber: true },
      })

      if (registration.cardNumber)
        await tx.rfidCard.updateMany({
          where: { cardNumber: registration.cardNumber },
          data: {
            status: 'available',
            updatedBy: nameOf(by),
          },
        })

      return true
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
