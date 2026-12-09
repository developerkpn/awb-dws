import { prisma } from '../../config/prisma'
import { PRESENCE_TAP_TYPES } from '../../lib/flow-helpers'
import type { SiteDbClient } from '../../types/tcs'
import type { Prisma } from '../../generated/prisma/client'

export default {
  findRegistrationWithFlow(registrationId: string, db: SiteDbClient = prisma) {
    return db.registration.findUnique({
      where: { id: registrationId },
      include: {
        commodity: true,
        holdStage: true,
        weighingTransaction: true,
        flow: {
          include: {
            commodity: true,
            stages: {
              orderBy: { stepOrder: 'asc' },
            },
          },
        },
        submissions: true,
        tapRecords: true,
        managerChecks: true,
        labHoldDecisions: true,
      },
    })
  },

  findLatestLabSettlement(
    registrationId: string,
    stageIds: string[],
    cycleCount: number,
    retryCounter: number,
  ) {
    return prisma.stageSubmission.findFirst({
      where: {
        registrationId,
        stageId: { in: stageIds },
        cycleCount,
        retryCounter,
        status: {
          in: ['approved', 'rejected'],
        },
      },
      orderBy: { submittedAt: 'desc' },
    })
  },

  findLatestHoldSubmission(
    registrationId: string,
    stageId: string,
    cycleCount: number,
    retryCounter: number,
    db: SiteDbClient = prisma,
  ) {
    return db.stageSubmission.findFirst({
      where: {
        registrationId,
        stageId,
        cycleCount,
        retryCounter,
        status: 'hold',
      },
      orderBy: { submittedAt: 'desc' },
    })
  },

  hasPresenceTap(
    registrationId: string,
    stageId: string,
    cycleCount: number,
    db: SiteDbClient = prisma,
  ) {
    return db.tapRecord
      .findFirst({
        where: {
          registrationId,
          stageId,
          cycleCount,
          tapType: {
            in: [...PRESENCE_TAP_TYPES],
          },
        },
        select: { id: true },
      })
      .then(Boolean)
  },

  hasStartedSubmission(
    registrationId: string,
    stageId: string,
    cycleCount: number,
    retryCounter: number,
    db: SiteDbClient = prisma,
  ) {
    return db.stageSubmission
      .findFirst({
        where: {
          registrationId,
          stageId,
          cycleCount,
          retryCounter,
          status: 'started',
        },
        select: { id: true },
      })
      .then(Boolean)
  },

  createSubmission(
    data: {
      registrationId: string
      stageId: string
      status: string
      submittedData: string
      remarks: string | null
      submittedBy: string
      submittedAt: Date
      cycleCount: number
      retryCounter: number
      specStatus: string | null
    },
    db: SiteDbClient = prisma,
  ) {
    return db.stageSubmission.create({ data })
  },

  findAttemptPhotos(
    registrationId: string,
    stageId: string,
    cycleCount: number,
    retryCounter: number,
    db: SiteDbClient = prisma,
  ) {
    return db.stagePhoto.findMany({
      where: {
        registrationId,
        stageId,
        cycleCount,
        retryCounter,
      },
      orderBy: { photoSequence: 'asc' },
    })
  },

  deleteAttemptPhotos(
    registrationId: string,
    stageId: string,
    cycleCount: number,
    retryCounter: number,
    db: SiteDbClient = prisma,
  ) {
    return db.stagePhoto.deleteMany({
      where: {
        registrationId,
        stageId,
        cycleCount,
        retryCounter,
      },
    })
  },

  createStagePhoto(
    data: {
      registrationId: string
      stageId: string
      photoData: string
      photoSequence: number
      cycleCount: number
      retryCounter: number
      takenAt: Date
      takenBy: string | null
    },
    db: SiteDbClient = prisma,
  ) {
    return db.stagePhoto.create({ data })
  },

  updateRegistration(
    registrationId: string,
    data: Prisma.RegistrationUpdateInput,
    db: SiteDbClient = prisma,
  ) {
    return db.registration.update({
      where: { id: registrationId },
      data,
    })
  },

  findApprovedSubmissionsForGroup(
    registrationId: string,
    stageIds: string[],
    cycleCount: number,
    retryCounter: number,
    db: SiteDbClient = prisma,
  ) {
    return db.stageSubmission.findMany({
      where: {
        registrationId,
        stageId: { in: stageIds },
        cycleCount,
        retryCounter,
        status: 'approved',
      },
      select: { stageId: true },
    })
  },

  createManagerCheck(
    data: {
      registrationId: string
      stageId: string
      cycleCount: number
      retryCounter: number
      isRandom: boolean
      checkStatus: string
    },
    db: SiteDbClient = prisma,
  ) {
    return db.managerCheck.create({ data })
  },

  findBeritaAcaraByHoldSubmission(holdSubmissionId: string, db: SiteDbClient = prisma) {
    return db.labBeritaAcara.findUnique({
      where: { holdSubmissionId },
    })
  },

  findMaxBeritaAcaraSequence(year: number, db: SiteDbClient = prisma) {
    return db.labBeritaAcara
      .aggregate({
        where: { baYear: year },
        _max: { sequenceNo: true },
      })
      .then((res) => res._max.sequenceNo ?? 0)
  },

  createBeritaAcara(data: Prisma.LabBeritaAcaraUncheckedCreateInput, db: SiteDbClient = prisma) {
    return db.labBeritaAcara.create({ data })
  },

  linkBeritaAcaraDecision(baId: string, decisionId: string, db: SiteDbClient = prisma) {
    return db.labBeritaAcara.update({
      where: { id: baId },
      data: { decisionId },
    })
  },

  createLabHoldDecision(
    data: Prisma.LabHoldDecisionUncheckedCreateInput,
    db: SiteDbClient = prisma,
  ) {
    return db.labHoldDecision.create({ data })
  },

  findLatestSubmissionForStageAttempt(
    registrationId: string,
    stageId: string,
    cycleCount: number,
    retryCounter: number,
  ) {
    return prisma.stageSubmission.findFirst({
      where: {
        registrationId,
        stageId,
        cycleCount,
        retryCounter,
      },
      orderBy: { submittedAt: 'desc' },
    })
  },

  findDecisionBySubmissionId(decisionSubmissionId: string) {
    return prisma.labHoldDecision.findFirst({
      where: { decisionSubmissionId },
    })
  },

  runInTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return prisma.$transaction(fn)
  },
}
