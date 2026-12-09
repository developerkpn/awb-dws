import { prisma } from '../../config/prisma'
import type { Prisma } from '../../generated/prisma/client'

export default {
  findActiveCommodityFlow(commodityCode: string, transactionType: string) {
    return prisma.flow.findFirst({
      where: {
        isActive: true,
        transactionType,
        commodity: {
          code: commodityCode.toUpperCase(),
          isActive: true,
        },
      },
      include: {
        commodity: true,
        stages: {
          orderBy: { stepOrder: 'asc' },
        },
      },
    })
  },

  findCardByNo(cardNo: string) {
    return prisma.rfidCard.findUnique({
      where: { cardNo },
    })
  },

  findActiveRegistrationUsingCard(cardNo: string) {
    return prisma.registration.findFirst({
      where: {
        cardNo,
        registStatus: {
          notIn: ['completed', 'rejected', 'cancelled'],
        },
      },
    })
  },

  async createRegistrationWithCardAndWeighing(params: {
    registrationData: Prisma.RegistrationUncheckedCreateInput
    cardNo?: string | null
    weighingData?: {
      gatePassNumber: string
      doNumbers: string | null
      contractNo: string | null
      tonaseKebun: number | null
    } | null
  }) {
    return prisma.$transaction(async (tx) => {
      const registration = await tx.registration.create({
        data: params.registrationData,
      })

      if (params.cardNo) {
        await tx.rfidCard.upsert({
          where: { cardNo: params.cardNo },
          create: {
            cardNo: params.cardNo,
            status: 'occupied',
            updatedBy: params.registrationData.createdBy ?? 'registration',
          },
          update: {
            status: 'occupied',
            updatedBy: params.registrationData.createdBy ?? 'registration',
          },
        })
      }

      if (params.weighingData) {
        await tx.weighingTransaction.create({
          data: {
            registrationId: registration.id,
            gatePassNumber: params.weighingData.gatePassNumber,
            doNumbers: params.weighingData.doNumbers,
            contractNo: params.weighingData.contractNo,
            tonaseKebun: params.weighingData.tonaseKebun,
            netEstate: params.weighingData.tonaseKebun,
          },
        })
      }

      return registration
    })
  },
}
