import { prisma } from '../../config/prisma'
import { PRESENCE_TAP_TYPES } from '../../lib/flow-helpers'
import type { SiteDbClient } from '../../types/tcs'
import type { Prisma } from '../../generated/prisma/client'

export default {
  findRegistrationWithFlow(registrationId: string, db: SiteDbClient = prisma) {
    return db.registration.findUnique({
      where: { id: registrationId },
      include: {
        stage: true,
        holdStage: true,
        weighing: true,
        dos: {
          orderBy: { lineNumber: 'asc' },
        },
        flow: {
          include: {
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
    flowCode: string,
    stageCodes: string[],
    cycleCount: number,
    retryCounter: number,
  ) {
    return prisma.stageSubmission.findFirst({
      where: {
        registrationId,
        flowCode,
        stageCode: { in: stageCodes },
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
    flowCode: string,
    stageCode: string,
    cycleCount: number,
    retryCounter: number,
    db: SiteDbClient = prisma,
  ) {
    return db.stageSubmission.findFirst({
      where: {
        registrationId,
        flowCode,
        stageCode,
        cycleCount,
        retryCounter,
        status: 'hold',
      },
      orderBy: { submittedAt: 'desc' },
    })
  },

  hasPresenceTap(
    registrationId: string,
    flowCode: string,
    stageCode: string,
    cycleCount: number,
    db: SiteDbClient = prisma,
  ) {
    return db.tapRecord
      .findFirst({
        where: {
          registrationId,
          flowCode,
          stageCode,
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
    flowCode: string,
    stageCode: string,
    cycleCount: number,
    retryCounter: number,
    db: SiteDbClient = prisma,
  ) {
    return db.stageSubmission
      .findFirst({
        where: {
          registrationId,
          flowCode,
          stageCode,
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
      flowCode: string
      stageCode: string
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
    flowCode: string,
    stageCode: string,
    cycleCount: number,
    retryCounter: number,
    db: SiteDbClient = prisma,
  ) {
    return db.stagePhoto.findMany({
      where: {
        registrationId,
        flowCode,
        stageCode,
        cycleCount,
        retryCounter,
      },
      orderBy: { photoSequence: 'asc' },
    })
  },

  deleteAttemptPhotos(
    registrationId: string,
    flowCode: string,
    stageCode: string,
    cycleCount: number,
    retryCounter: number,
    db: SiteDbClient = prisma,
  ) {
    return db.stagePhoto.deleteMany({
      where: {
        registrationId,
        flowCode,
        stageCode,
        cycleCount,
        retryCounter,
      },
    })
  },

  createStagePhoto(
    data: {
      registrationId: string
      flowCode: string
      stageCode: string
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

  async hasOpenWeighing(registrationId: string, db: SiteDbClient = prisma) {
    return (
      (await db.weighing.count({
        where: {
          registrationId,
          status: 'OPEN',
        },
      })) > 0
    )
  },

  cancelOpenWeighing(registrationId: string, db: SiteDbClient = prisma) {
    return db.weighing.updateMany({
      where: {
        registrationId,
        status: 'OPEN',
      },
      data: { status: 'CANCELLED' },
    })
  },

  /** Bumps updated_at only if nobody changed the registration since it was checked; 0 means a race. */
  async claimRegistration(registrationId: string, checkedAt: Date, db: SiteDbClient = prisma) {
    const { count } = await db.registration.updateMany({
      where: {
        id: registrationId,
        updatedAt: checkedAt,
      },
      data: {
        updatedAt: new Date(),
      },
    })

    return count === 1
  },

  updateRegistration(
    registrationId: string,
    data: Prisma.RegistrationUpdateInput | Prisma.RegistrationUncheckedUpdateInput,
    db: SiteDbClient = prisma,
  ) {
    return db.registration.update({
      where: { id: registrationId },
      data,
    })
  },

  findApprovedSubmissionsForGroup(
    registrationId: string,
    flowCode: string,
    stageCodes: string[],
    cycleCount: number,
    retryCounter: number,
    db: SiteDbClient = prisma,
  ) {
    return db.stageSubmission.findMany({
      where: {
        registrationId,
        flowCode,
        stageCode: { in: stageCodes },
        cycleCount,
        retryCounter,
        status: 'approved',
      },
      select: { stageCode: true },
    })
  },

  createManagerCheck(
    data: {
      registrationId: string
      flowCode: string
      stageCode: string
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
    flowCode: string,
    stageCode: string,
    cycleCount: number,
    retryCounter: number,
  ) {
    return prisma.stageSubmission.findFirst({
      where: {
        registrationId,
        flowCode,
        stageCode,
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
