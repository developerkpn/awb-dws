import {
  isEndedRegistrationStatus,
  openRegistrationStatuses,
  registrationPhaseStages,
  type RegistrationPhase,
} from '@awb/contracts'
import { prisma } from '../../config/prisma'
import { Prisma } from '../../generated/prisma/client'
import type {
  DecodedPhoto,
  FlowPlacement,
  RegistrationListFilter,
  ResolvedRegistration,
} from '../../types/registration'

const blank = (value: string) => value || null
const decimal = (value: string) => (value ? new Prisma.Decimal(value) : null)

const operatorName = {
  select: { name: true },
} as const

export const REGISTRATION_LIST_INCLUDE = {
  createdBy: operatorName,
  revisedBy: operatorName,
  cancelledBy: operatorName,
  checkedOutBy: operatorName,
  flow: {
    select: {
      code: true,
      name: true,
      _count: {
        select: { stages: true },
      },
    },
  },
  stage: {
    select: {
      stageCode: true,
      name: true,
      stepOrder: true,
    },
  },
  dos: {
    select: {
      doNumber: true,
      poNumber: true,
      poItem: true,
      transactionCode: true,
      commodityCode: true,
      commodityName: true,
      relationName: true,
    },
    orderBy: { lineNumber: 'asc' },
  },
  photos: {
    select: { kind: true },
  },
  weighing: {
    select: { status: true },
  },
} as const

function baseWhere(filter: RegistrationListFilter): Prisma.RegistrationWhereInput {
  const search = filter.search?.trim()

  return {
    AND: [
      filter.from
        ? {
            registeredAt: {
              gte: new Date(filter.from),
            },
          }
        : {},
      filter.to
        ? {
            registeredAt: {
              lte: new Date(filter.to),
            },
          }
        : {},
      search
        ? {
            OR: [
              {
                number: { contains: search },
              },
              {
                plateNumber: { contains: search },
              },
              {
                driverName: { contains: search },
              },
              {
                licenseNumber: { contains: search },
              },
              {
                deliveryNote: { contains: search },
              },
              {
                cardNumber: { contains: search },
              },
              {
                queueTicketNumber: { contains: search },
              },
              {
                referenceNumber: { contains: search },
              },
              {
                dos: {
                  some: {
                    OR: [
                      {
                        doNumber: { contains: search },
                      },
                      {
                        poNumber: { contains: search },
                      },
                    ],
                  },
                },
              },
            ],
          }
        : {},
    ],
  }
}

function phaseWhere(phase?: RegistrationPhase): Prisma.RegistrationWhereInput {
  if (!phase) return {}

  if (isEndedRegistrationStatus(phase)) return { status: phase }

  return {
    status: {
      in: [...openRegistrationStatuses],
    },
    stageCode: {
      in: [...registrationPhaseStages[phase]],
    },
  }
}

function nextNumber(tx: Prisma.TransactionClient) {
  return tx.counter.upsert({
    where: { key: 'registration' },
    create: {
      key: 'registration',
      value: 1,
    },
    update: {
      value: { increment: 1 },
    },
  })
}

export default {
  async list(filter: RegistrationListFilter) {
    const where = baseWhere(filter)

    const listWhere: Prisma.RegistrationWhereInput = {
      AND: [where, phaseWhere(filter.phase)],
    }

    const [items, total, groups] = await Promise.all([
      prisma.registration.findMany({
        where: listWhere,
        include: REGISTRATION_LIST_INCLUDE,
        orderBy: [{ [filter.sortBy]: filter.sortDirection }, { id: filter.sortDirection }],
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      prisma.registration.count({ where: listWhere }),
      prisma.registration.groupBy({
        by: ['status', 'stageCode'],
        where,
        _count: { _all: true },
      }),
    ])

    return {
      items,
      total,
      groups,
    }
  },
  /** Rules for a transaction type, plus the commodity rules for the given commodities. */
  flowRules(transactionCode: string, commodityCodes: string[]) {
    return prisma.flowRule.findMany({
      where: {
        flow: { isActive: true },
        OR: [
          {
            transactionCode,
            commodityCode: null,
          },
          {
            commodityCode: { in: commodityCodes },
            OR: [{ transactionCode }, { transactionCode: null }],
          },
        ],
      },
      select: {
        transactionCode: true,
        commodityCode: true,
        flowCode: true,
      },
    })
  },
  /** The unfinished registration that still holds this card, if any. */
  /** Registration out at regist_out; conditional, so two consoles cannot check the truck out twice. */
  async checkOut(id: string, operatorId: string) {
    const done = await prisma.registration.updateMany({
      where: {
        id,
        status: 'ACTIVE',
        stageCode: 'regist_out',
      },
      data: {
        status: 'COMPLETED',
        checkedOutAt: new Date(),
        checkedOutById: operatorId,
      },
    })

    return done.count === 1
  },
  checkOutSource(id: string) {
    return prisma.registration.findUnique({
      where: { id },
      select: {
        id: true,
        number: true,
        status: true,
        stageCode: true,
        weighing: {
          select: { number: true },
        },
      },
    })
  },
  /** A security or bypass card belongs to staff and is never given to a truck. */
  staffCard(cardNumber: string) {
    return prisma.rfidCard.findFirst({
      where: {
        cardNumber,
        OR: [{ isSecurityCard: true }, { isBypassCard: true }],
      },
      select: { isSecurityCard: true },
    })
  },
  holderOfCard(cardNumber: string) {
    return prisma.registration.findFirst({
      where: {
        cardNumber,
        status: {
          in: [...openRegistrationStatuses],
        },
      },
      select: {
        id: true,
        number: true,
        plateNumber: true,
      },
    })
  },
  /** The registration, not cancelled, that was filled from this upstream ticket or prereg code. */
  holderOfCode(sourceCode: string) {
    return prisma.registration.findFirst({
      where: {
        sourceCode,
        status: { not: 'CANCELLED' },
      },
      select: {
        id: true,
        number: true,
        plateNumber: true,
      },
    })
  },
  /** Which of these codes are already on a registration that is not cancelled. */
  async heldCodes(codes: string[]) {
    if (!codes.length) return new Set<string>()

    const rows = await prisma.registration.findMany({
      where: {
        sourceCode: { in: codes },
        status: { not: 'CANCELLED' },
      },
      select: { sourceCode: true },
    })

    return new Set(rows.flatMap((row) => (row.sourceCode ? [row.sourceCode] : [])))
  },
  /** The first registration, not cancelled, that carries each loading note. */
  async loadingNoteHolders(numbers: string[]) {
    const rows = await prisma.registrationDo.findMany({
      where: {
        loadingNoteNumber: { in: numbers },
        registration: {
          status: { not: 'CANCELLED' },
        },
      },
      select: {
        loadingNoteNumber: true,
        registration: {
          select: {
            id: true,
            number: true,
            plateNumber: true,
          },
        },
      },
      orderBy: {
        registration: { registeredAt: 'asc' },
      },
    })

    const holders = new Map<string, (typeof rows)[number]['registration']>()

    for (const row of rows) {
      if (row.loadingNoteNumber && !holders.has(row.loadingNoteNumber))
        holders.set(row.loadingNoteNumber, row.registration)
    }

    return holders
  },
  photo(registrationId: string, kind: string) {
    return prisma.registrationPhoto.findUnique({
      where: {
        registrationId_kind: {
          registrationId,
          kind,
        },
      },
      select: {
        mimeType: true,
        content: true,
      },
    })
  },
  flowStages(flowCode: string) {
    return prisma.flowStage.findMany({
      where: { flowCode },
      orderBy: { stepOrder: 'asc' },
      select: { stageCode: true },
    })
  },
  create(
    data: ResolvedRegistration,
    placement: FlowPlacement,
    driverPhoto: DecodedPhoto,
    createdById: string,
  ) {
    const otherParty = data.hasOtherPartyWeight
      ? {
          otherPartyReference: blank(data.otherPartyReference),
          otherPartyWeighedAt: data.otherPartyWeighedAt ? new Date(data.otherPartyWeighedAt) : null,
          otherPartyGross: decimal(data.otherPartyGross),
          otherPartyTare: decimal(data.otherPartyTare),
          otherPartyDeduction: decimal(data.otherPartyDeduction),
          otherPartyNet: new Prisma.Decimal(data.otherPartyGross || 0)
            .minus(data.otherPartyTare || 0)
            .minus(data.otherPartyDeduction || 0),
        }
      : {}

    return prisma.$transaction(async (tx) => {
      const counter = await nextNumber(tx)

      return tx.registration.create({
        data: {
          number: 'GP' + String(counter.value).padStart(7, '0'),
          registeredAt: new Date(),
          flowCode: placement.flowCode,
          stageCode: placement.stageCode,
          status: 'ACTIVE',
          source: data.source,
          sourceCode: blank(data.sourceCode),
          cardNumber: data.cardNumber,
          queueTicketNumber: blank(data.queueTicketNumber),
          weighingType: data.weighingType,
          plateNumber: data.plateNumber,
          transporterCode: blank(data.transporterCode),
          transporterName: blank(data.transporterName),
          licenseNumber: blank(data.licenseNumber),
          driverName: blank(data.driverName),
          tankerNumber: blank(data.tankerNumber),
          passengerCount: data.passengerCount,
          passengerNames: blank(data.passengerNames),
          needsLastWeighingCheck: data.needsLastWeighingCheck,
          deliveryNote: blank(data.deliveryNote),
          isDifferentEstate: data.isDifferentEstate,
          isReturn: data.isReturn,
          sealNumber: blank(data.sealNumber),
          ticketRemark: blank(data.ticketRemark),
          reportRemark: blank(data.reportRemark),
          additionalInfo: blank(data.additionalInfo),
          destinationCode: blank(data.destinationCode),
          destinationName: data.destinationName,
          containerNumber: blank(data.containerNumber),
          containerSealNumber: blank(data.containerSealNumber),
          needsContainerCheck: data.needsContainerCheck,
          hasOtherPartyWeight: data.hasOtherPartyWeight,
          ...otherParty,
          createdById,
          dos: {
            create: data.dos.map((line, index) => ({
              lineNumber: index + 1,
              transactionCode: line.transactionCode.toUpperCase(),
              transactionName: blank(line.transactionName),
              doNumber: line.doNumber,
              poNumber: blank(line.poNumber),
              poItem: blank(line.poItem),
              piNumber: blank(line.piNumber),
              commodityCode: blank(line.commodityCode),
              commodityName: blank(line.commodityName),
              contractNumber: blank(line.contractNumber),
              relationCode: blank(line.relationCode),
              relationName: blank(line.relationName),
              transporterCode: blank(line.transporterCode),
              estate: blank(line.estate),
              factoryNet: decimal(line.factoryNet),
              soItem: blank(line.soItem),
              loadingNoteNumber: blank(line.loadingNoteNumber),
              quantityKg: decimal(line.quantityKg),
              loadingNotePlannedKg: decimal(line.loadingNotePlannedKg),
              overDeliveryPercent: decimal(line.overDeliveryPercent),
              stoNumber: blank(line.stoNumber),
              deductionKg: decimal(line.deductionKg),
              deductionPercent: decimal(line.deductionPercent),
              qualities: {
                create: line.qualities.map((quality, qualityIndex) => ({
                  lineNumber: qualityIndex + 1,
                  code: quality.code,
                  name: blank(quality.name),
                  sapSpecification: quality.sapSpecification,
                  estateValue: blank(quality.estateValue),
                  isNetDeduction: quality.isNetDeduction,
                })),
              },
            })),
          },
          photos: {
            create: {
              kind: 'DRIVER',
              mimeType: driverPhoto.mimeType,
              content: driverPhoto.content,
              sizeBytes: driverPhoto.content.byteLength,
            },
          },
        },
        select: {
          id: true,
          number: true,
        },
      })
    })
  },
}
