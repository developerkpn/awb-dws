import {
  canUserAccessStationCommodity,
  grantingStationRole,
  parseStageConfig,
  parseStageFlags,
  primaryDoOf,
  resolveCurrentStage,
  resolveNextEffectiveStage,
  skippedStageCodesFromFlags,
  toTcsStatus,
} from '../../lib/flow-helpers'
import { MobileApiError, safeJsonParse } from '../../lib/mobile-response'
import journeyService from '../journey/journey.service'
import stageRepository from './stage.repository'
import type {
  LoadedRegistrationWithFlow,
  LoadedStageRecord,
  MobileAuthUser,
  SiteDbClient,
  StageConfigData,
} from '../../types/tcs'
import type { Prisma } from '../../generated/prisma/client'

const ROMAN_MONTHS: Record<number, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V',
  6: 'VI',
  7: 'VII',
  8: 'VIII',
  9: 'IX',
  10: 'X',
  11: 'XI',
  12: 'XII',
}

function normalizeDynamicPayload(
  rawBody: Record<string, unknown>,
  config: StageConfigData,
): { data: Record<string, unknown>; photos: string[] } {
  const photos = Array.isArray(rawBody.photos) ? rawBody.photos.map(String) : []

  if (rawBody.data && typeof rawBody.data === 'object' && !Array.isArray(rawBody.data)) {
    return {
      data: rawBody.data as Record<string, unknown>,
      photos,
    }
  }

  const data: Record<string, unknown> = {}

  for (const field of config.fields ?? []) {
    if (field.name in rawBody) {
      data[field.name] = rawBody[field.name]
    }
  }

  if ('spec_status' in rawBody) {
    data.spec_status = rawBody.spec_status
  }

  return {
    data,
    photos,
  }
}

function validateDynamicPayload(
  stage: LoadedStageRecord,
  rawBody: Record<string, unknown>,
  skipValidation: boolean,
): { data: Record<string, unknown>; photos: string[] } {
  const config = parseStageConfig(stage.config)
  const normalized = normalizeDynamicPayload(rawBody, config)

  if (skipValidation) {
    return normalized
  }

  const errors: Record<string, string[]> = {}
  const data = normalized.data

  for (const field of config.fields ?? []) {
    const label = field.label ?? field.name
    const val = data[field.name]
    const isEmpty = val === undefined || val === null || String(val).trim() === ''

    if (field.required && isEmpty) {
      errors[`data.${field.name}`] = [`The ${label} field is required.`]
      continue
    }

    if (isEmpty) {
      continue
    }

    if (field.type === 'decimal' || field.type === 'number') {
      if (Number.isNaN(Number(val))) {
        errors[`data.${field.name}`] = [`The ${label} field must be a number.`]
      }
    } else if (field.type === 'boolean') {
      const validBool =
        typeof val === 'boolean' || val === 'true' || val === 'false' || val === 0 || val === 1

      if (!validBool) {
        errors[`data.${field.name}`] = [`The ${label} field must be a boolean.`]
      }
    }
  }

  if (config.requires_photos) {
    const minPhotos = Number(config.min_photos ?? 0)
    const maxPhotos = config.max_photos ? Number(config.max_photos) : null

    if (minPhotos > 0 && normalized.photos.length < minPhotos) {
      errors.photos = [`At least ${minPhotos} photos are required.`]
    } else if (maxPhotos !== null && normalized.photos.length > maxPhotos) {
      errors.photos = [`No more than ${maxPhotos} photos are allowed.`]
    }
  }

  const firstKey = Object.keys(errors)[0]

  if (firstKey) {
    throw new MobileApiError(errors[firstKey]![0]!, 422, errors)
  }

  return normalized
}

export async function advanceRegistration(
  registration: LoadedRegistrationWithFlow,
  db: SiteDbClient,
): Promise<LoadedRegistrationWithFlow> {
  const current = resolveCurrentStage(registration.flow.stages, registration.stageCode)
  const currentConfig = parseStageConfig(current?.config)
  const nextRetry = currentConfig.hold_action === 'resample' ? 0 : registration.retryCounter
  const skipped = skippedStageCodesFromFlags(registration.stageFlags)

  const nextStage = resolveNextEffectiveStage(
    registration.flow.stages,
    registration.stageCode,
    skipped,
  )

  if (!nextStage) {
    await stageRepository.updateRegistration(
      registration.id,
      {
        status: 'COMPLETED',
        holdStageCode: null,
        retryCounter: nextRetry,
      },
      db,
    )
  } else {
    await stageRepository.updateRegistration(
      registration.id,
      {
        stageCode: nextStage.stageCode,
        status: 'ACTIVE',
        holdStageCode: null,
        retryCounter: nextRetry,
      },
      db,
    )
  }

  return (await stageRepository.findRegistrationWithFlow(registration.id, db)) ?? registration
}

export async function progressAfterStageApproval(
  registration: LoadedRegistrationWithFlow,
  currentStage: LoadedStageRecord,
  db: SiteDbClient,
): Promise<LoadedRegistrationWithFlow> {
  if (currentStage.parallelGroup) {
    const groupStages = registration.flow.stages.filter(
      (s) => s.parallelGroup === currentStage.parallelGroup,
    )

    const skipped = skippedStageCodesFromFlags(registration.stageFlags)

    const requiredStages = groupStages.filter(
      (s) => !(s.isOptional && skipped.includes(s.stageCode)),
    )

    const approvedSubs = await stageRepository.findApprovedSubmissionsForGroup(
      registration.id,
      registration.flowCode,
      requiredStages.map((s) => s.stageCode),
      registration.cycleCount,
      registration.retryCounter,
      db,
    )

    const approvedCodes = new Set(approvedSubs.map((s) => s.stageCode))
    const allComplete = requiredStages.every((s) => approvedCodes.has(s.stageCode))

    if (!allComplete) {
      if (registration.status === 'ON_HOLD' && registration.holdStageCode) {
        if (!approvedCodes.has(registration.holdStageCode)) {
          return registration
        }
      }

      await stageRepository.updateRegistration(
        registration.id,
        {
          status: 'ACTIVE',
          holdStageCode: null,
        },
        db,
      )

      return (await stageRepository.findRegistrationWithFlow(registration.id, db)) ?? registration
    }
  }

  return advanceRegistration(registration, db)
}

/** Moved only by the console (registration and weighbridge), never by a mobile stage submit. */
const CONSOLE_ONLY_STAGES = ['regist_in', 'wb_in', 'wb_out', 'regist_out']

export async function routeRejectedRegistration(
  registration: LoadedRegistrationWithFlow,
  db: SiteDbClient,
): Promise<LoadedRegistrationWithFlow> {
  const flags = parseStageFlags(registration.stageFlags)

  flags.is_rejected = true

  const wbOutStage = registration.flow.stages.find((s) => s.stageCode === 'wb_out')
  const exitStage = registration.flow.stages.find((s) => s.stageCode === 'regist_out')
  const targetStage = wbOutStage ?? exitStage

  await stageRepository.updateRegistration(
    registration.id,
    {
      stageFlags: JSON.stringify(flags),
      holdStageCode: null,
      ...(targetStage
        ? {
            stageCode: targetStage.stageCode,
          }
        : {}),
      status: targetStage ? 'ACTIVE' : 'REJECTED',
    },
    db,
  )

  return (await stageRepository.findRegistrationWithFlow(registration.id, db)) ?? registration
}

async function applySkipDecision(
  registration: LoadedRegistrationWithFlow,
  stage: LoadedStageRecord,
  data: Record<string, unknown>,
  db: SiteDbClient,
): Promise<LoadedRegistrationWithFlow> {
  const config = parseStageConfig(stage.config)
  const field = config.skip_decision_field
  const skipList = config.skip_stages_on_false

  if (!field || !Array.isArray(skipList) || skipList.length === 0) {
    return registration
  }

  const value = data[field]
  const isFalse = value === false || value === 'false' || value === 0 || value === '0'

  if (!isFalse) {
    return registration
  }

  const flags = parseStageFlags(registration.stageFlags)
  const existing = Array.isArray(flags.skip_stages) ? flags.skip_stages : []

  flags.skip_stages = [...new Set([...existing, ...skipList])]

  const updatedFlags = JSON.stringify(flags)

  await stageRepository.updateRegistration(registration.id, { stageFlags: updatedFlags }, db)

  return {
    ...registration,
    stageFlags: updatedFlags,
  }
}

async function maybeTriggerRandomCheck(
  registration: LoadedRegistrationWithFlow,
  stage: LoadedStageRecord,
  db: SiteDbClient,
): Promise<boolean> {
  const probability = Number(process.env.RANDOM_CHECK_PROBABILITY ?? 0)
  const excluded = ['regist_in', 'wb_in', 'wb_out', 'regist_out']

  if (probability <= 0 || excluded.includes(stage.stageCode)) {
    return false
  }

  let reg = registration

  if (!reg.randomCheckDecidedAt) {
    const roll = Math.floor(Math.random() * 100) + 1
    let targetStageCode: string | null = null

    if (roll <= probability) {
      const floor = Math.min(reg.stage.stepOrder, stage.stepOrder)
      const skipped = skippedStageCodesFromFlags(reg.stageFlags)

      const candidates = reg.flow.stages.filter(
        (c) =>
          c.stepOrder >= floor &&
          !excluded.includes(c.stageCode) &&
          !(c.isOptional && skipped.includes(c.stageCode)),
      )

      if (candidates.length > 0) {
        const picked = candidates[Math.floor(Math.random() * candidates.length)]

        targetStageCode = picked?.stageCode ?? null
      }
    }

    const decidedAt = new Date()

    await stageRepository.updateRegistration(
      reg.id,
      {
        randomCheckDecidedAt: decidedAt,
        ...(targetStageCode
          ? {
              randomCheckStage: {
                connect: {
                  flowCode_stageCode: {
                    flowCode: reg.flowCode,
                    stageCode: targetStageCode,
                  },
                },
              },
            }
          : {}),
      },
      db,
    )

    reg = (await stageRepository.findRegistrationWithFlow(reg.id, db)) ?? reg
  }

  if (reg.randomCheckStageCode !== stage.stageCode) {
    return false
  }

  const alreadyChecked = reg.managerChecks.some(
    (c) =>
      c.isRandom &&
      c.flowCode === stage.flowCode &&
      c.stageCode === stage.stageCode &&
      c.cycleCount === reg.cycleCount &&
      c.retryCounter === reg.retryCounter,
  )

  if (alreadyChecked) {
    return false
  }

  await stageRepository.createManagerCheck(
    {
      registrationId: reg.id,
      flowCode: stage.flowCode,
      stageCode: stage.stageCode,
      cycleCount: reg.cycleCount,
      retryCounter: reg.retryCounter,
      isRandom: true,
      checkStatus: 'PENDING',
    },
    db,
  )

  await stageRepository.updateRegistration(
    reg.id,
    {
      status: 'RANDOM_CHECK',
    },
    db,
  )

  return true
}

export async function approveStageOutcome(
  registration: LoadedRegistrationWithFlow,
  stage: LoadedStageRecord,
  data: Record<string, unknown>,
  db: SiteDbClient,
): Promise<boolean> {
  const afterSkip = await applySkipDecision(registration, stage, data, db)
  const flagged = await maybeTriggerRandomCheck(afterSkip, stage, db)

  if (flagged) {
    return true
  }

  await progressAfterStageApproval(afterSkip, stage, db)

  return false
}

export async function settleLabHold(
  params: {
    registration: LoadedRegistrationWithFlow
    stage: LoadedStageRecord
    decisionStatus: 'approved' | 'rejected'
    decisionSubmissionId: string
    submittedData: Record<string, unknown>
    remarks: string | null
    specStatus: string | null
    decidedByUsername: string
    decidedByUserId: string | null
    decidedRole: string
    decidedVia: 'lab_leader' | 'lab_station'
    baNumber?: string | null
    decidedAt: Date
    cycleCount: number
    retryCounter: number
  },
  db: SiteDbClient,
) {
  const hold = await stageRepository.findLatestHoldSubmission(
    params.registration.id,
    params.stage.flowCode,
    params.stage.stageCode,
    params.cycleCount,
    params.retryCounter,
    db,
  )

  const ba = hold ? await stageRepository.findBeritaAcaraByHoldSubmission(hold.id, db) : null

  const approve = params.decisionStatus === 'approved'
  let randomCheck = false

  if (approve) {
    randomCheck = await approveStageOutcome(
      params.registration,
      params.stage,
      params.submittedData,
      db,
    )
  } else {
    await routeRejectedRegistration(params.registration, db)
  }

  const decisionRow = await stageRepository.createLabHoldDecision(
    {
      registrationId: params.registration.id,
      flowCode: params.stage.flowCode,
      stageCode: params.stage.stageCode,
      cycleCount: params.cycleCount,
      retryCounter: params.retryCounter,
      holdSubmissionId: hold?.id ?? null,
      decisionSubmissionId: params.decisionSubmissionId,
      decision: approve ? 'approve' : 'reject',
      specStatus: params.specStatus,
      randomCheck,
      decidedBy: params.decidedByUsername,
      decidedByUserId: params.decidedByUserId,
      decidedRole: params.decidedRole,
      decidedVia: params.decidedVia,
      decidedAt: params.decidedAt,
      note: params.remarks,
      baNumber: params.baNumber ?? ba?.baNumber ?? null,
      heldBy: hold?.submittedBy ?? null,
      heldAt: hold?.submittedAt ?? null,
    },
    db,
  )

  if (ba) {
    await stageRepository.linkBeritaAcaraDecision(ba.id, decisionRow.id, db)
  }

  return decisionRow
}

async function createBeritaAcaraForHold(
  registration: LoadedRegistrationWithFlow,
  stage: LoadedStageRecord,
  holdSubmission: {
    id: string
    submittedBy: string | null
    submittedAt: Date
    cycleCount: number
    retryCounter: number
    remarks: string | null
    submittedData: string | null
  },
  analystName: string,
  db: SiteDbClient,
) {
  const existing = await stageRepository.findBeritaAcaraByHoldSubmission(holdSubmission.id, db)

  if (existing) {
    return existing
  }

  const wibDate = new Date(holdSubmission.submittedAt.getTime() + 7 * 60 * 60 * 1000)
  const baYear = wibDate.getUTCFullYear()
  const month = wibDate.getUTCMonth() + 1
  const romanMonth = ROMAN_MONTHS[month] ?? 'I'

  const firstDo = primaryDoOf(registration.dos)
  const commodityCode = (firstDo?.commodityCode ?? '').toUpperCase() || 'GEN'
  const commodityName = firstDo?.commodityName ?? commodityCode

  const maxSeq = await stageRepository.findMaxBeritaAcaraSequence(baYear, db)
  const sequenceNo = maxSeq + 1
  const baNumber = `${String(sequenceNo).padStart(3, '0')}/QC/BA/${commodityCode}/${romanMonth}/${baYear}`

  return stageRepository.createBeritaAcara(
    {
      baNumber,
      baYear,
      sequenceNo,
      formNo: 'F/QC-006',
      registrationId: registration.id,
      flowCode: stage.flowCode,
      stageCode: stage.stageCode,
      cycleCount: holdSubmission.cycleCount,
      retryCounter: holdSubmission.retryCounter,
      holdSubmissionId: holdSubmission.id,
      commodityCode,
      commodityName,
      heldBy: holdSubmission.submittedBy ?? analystName,
      heldByName: analystName,
      heldAt: holdSubmission.submittedAt,
      holdRemarks: holdSubmission.remarks,
      snapshot: JSON.stringify({
        wb_ticket_no: registration.number,
        plate_number: registration.plateNumber,
        driver_name: registration.driverName ?? '',
        vendor_name: firstDo?.relationName ?? '',
        submitted_data: safeJsonParse(holdSubmission.submittedData, {}),
      }),
    },
    db,
  )
}

function resolveTargetStage(registration: LoadedRegistrationWithFlow, stageCode?: string | null) {
  const current = resolveCurrentStage(registration.flow.stages, registration.stageCode)

  if (!current) {
    return null
  }

  if (!stageCode || stageCode === current.stageCode) {
    return current
  }

  const candidate = registration.flow.stages.find((s) => s.stageCode === stageCode)

  if (!candidate) {
    return null
  }

  if (current.parallelGroup && candidate.parallelGroup === current.parallelGroup) {
    return candidate
  }

  return null
}

export default {
  async submit(
    user: MobileAuthUser,
    input: {
      registration_id: string
      status: 'approved' | 'rejected' | 'hold' | 'started'
      stage_code?: string | null
      spec_status?: 'in_spec' | 'out_spec' | null
      remarks?: string | null
      data?: Record<string, unknown> | null
      photos?: string[] | null
    },
    rawBody: Record<string, unknown>,
  ) {
    const registration = await stageRepository.findRegistrationWithFlow(input.registration_id)

    if (!registration) {
      throw new MobileApiError('Registration not found.', 404)
    }

    if (['COMPLETED', 'CANCELLED', 'REJECTED'].includes(registration.status)) {
      throw new MobileApiError(
        `This registration is already ${toTcsStatus(registration.status)} and cannot accept further submissions.`,
        422,
      )
    }

    if (registration.status === 'RANDOM_CHECK') {
      throw new MobileApiError(
        'This registration is held for a random manager check. It cannot accept further submissions until a manager decides.',
        422,
      )
    }

    const decides = input.status === 'approved' || input.status === 'rejected'

    if (decides && input.stage_code === 'lab' && registration.status !== 'ON_HOLD') {
      const labStageCodes = registration.flow.stages
        .filter((s) => s.stageCode === 'lab')
        .map((s) => s.stageCode)

      if (labStageCodes.length > 0) {
        const settled = await stageRepository.findLatestLabSettlement(
          registration.id,
          registration.flowCode,
          labStageCodes,
          registration.cycleCount,
          registration.retryCounter,
        )

        if (settled?.submittedBy) {
          throw new MobileApiError(
            `Hold ini sudah diputuskan oleh ${settled.submittedBy}.`,
            422,
            undefined,
            { lab_hold_decided_by: settled.submittedBy },
          )
        }
      }
    }

    const stage = resolveTargetStage(registration, input.stage_code)

    if (!stage) {
      throw new MobileApiError('No active stage found for this registration.', 400)
    }

    if (CONSOLE_ONLY_STAGES.includes(stage.stageCode)) {
      throw new MobileApiError(
        `Stage ${stage.stageCode} is done at the plant console (registration or weighbridge).`,
        422,
      )
    }

    const commodityCode = (primaryDoOf(registration.dos)?.commodityCode ?? '').toUpperCase()

    if (!canUserAccessStationCommodity(user.roles, stage.stageCode, commodityCode)) {
      throw new MobileApiError('Access denied for this station and commodity.', 403)
    }

    const settlesLabHold =
      decides &&
      stage.stageCode === 'lab' &&
      registration.status === 'ON_HOLD' &&
      registration.holdStageCode === stage.stageCode

    if (stage.requiresTapIn) {
      const tapped = await stageRepository.hasPresenceTap(
        registration.id,
        stage.flowCode,
        stage.stageCode,
        registration.cycleCount,
      )

      if (!tapped) {
        throw new MobileApiError('Driver has not tapped in at this station yet.', 403)
      }
    }

    const stageConfig = parseStageConfig(stage.config)
    const isTwoStep = Boolean(stageConfig.two_step ?? false)

    const hasStarted = isTwoStep
      ? await stageRepository.hasStartedSubmission(
          registration.id,
          stage.flowCode,
          stage.stageCode,
          registration.cycleCount,
          registration.retryCounter,
        )
      : false

    if (input.status === 'started') {
      if (!isTwoStep) {
        throw new MobileApiError('This stage does not support a Start action.', 422)
      }

      if (hasStarted) {
        throw new MobileApiError(
          'This vehicle is already started at this stage. You can only approve, hold, or reject it now.',
          422,
        )
      }
    } else if (isTwoStep && !hasStarted) {
      throw new MobileApiError(
        'You must Start this stage before approving, holding, or rejecting it.',
        422,
      )
    }

    const isFinishOnTwoStep = isTwoStep && hasStarted && input.status !== 'started'

    const validatedPayload = validateDynamicPayload(stage, rawBody, input.status === 'rejected')

    if (input.status === 'hold' && !stage.canHold) {
      throw new MobileApiError('Current stage cannot be held.', 422)
    }

    if (
      input.status === 'hold' &&
      registration.status === 'ON_HOLD' &&
      registration.holdStageCode === stage.stageCode
    ) {
      throw new MobileApiError(
        'This vehicle is already on hold at this stage. You can only approve or reject it.',
        422,
      )
    }

    if (
      input.status === 'hold' &&
      stageConfig.hold_action === 'resample' &&
      registration.retryCounter + 1 > stage.maxRetries
    ) {
      throw new MobileApiError('Maximum resamples reached. You can only approve or reject.', 422)
    }

    if (input.status === 'rejected' && !stage.canReject) {
      throw new MobileApiError('Current stage cannot be rejected.', 422)
    }

    const now = new Date()

    const result = await stageRepository.runInTransaction(async (tx: Prisma.TransactionClient) => {
      if (!(await stageRepository.claimRegistration(registration.id, registration.updatedAt, tx))) {
        throw new MobileApiError('Data truk baru saja berubah. Muat ulang lalu coba lagi.', 409)
      }

      const freshReg = await stageRepository.findRegistrationWithFlow(registration.id, tx)

      if (!freshReg) {
        throw new MobileApiError('Registration not found.', 404)
      }

      if (
        settlesLabHold &&
        !(freshReg.status === 'ON_HOLD' && freshReg.holdStageCode === stage.stageCode)
      ) {
        throw new MobileApiError('Hold ini sudah diputuskan.', 422)
      }

      const holdRow = settlesLabHold
        ? await stageRepository.findLatestHoldSubmission(
            freshReg.id,
            stage.flowCode,
            stage.stageCode,
            freshReg.cycleCount,
            freshReg.retryCounter,
            tx,
          )
        : null

      const dataSpec =
        typeof validatedPayload.data.spec_status === 'string'
          ? validatedPayload.data.spec_status
          : null

      const resolvedSpecStatus =
        input.spec_status ??
        dataSpec ??
        holdRow?.specStatus ??
        (input.status === 'hold' && stage.stageCode === 'lab' ? 'out_spec' : null)

      const resolvedRemarks =
        input.remarks ??
        (typeof validatedPayload.data.remarks === 'string' ? validatedPayload.data.remarks : null)

      const submission = await stageRepository.createSubmission(
        {
          registrationId: freshReg.id,
          flowCode: stage.flowCode,
          stageCode: stage.stageCode,
          status: input.status,
          submittedData: JSON.stringify(validatedPayload.data),
          remarks: resolvedRemarks,
          submittedBy: user.username,
          submittedAt: now,
          cycleCount: freshReg.cycleCount,
          retryCounter: freshReg.retryCounter,
          specStatus: resolvedSpecStatus,
        },
        tx,
      )

      if (isFinishOnTwoStep) {
        await stageRepository.deleteAttemptPhotos(
          freshReg.id,
          stage.flowCode,
          stage.stageCode,
          freshReg.cycleCount,
          freshReg.retryCounter,
          tx,
        )
      }

      const incomingPhotos = validatedPayload.photos

      if (incomingPhotos.length > 0) {
        for (let i = 0; i < incomingPhotos.length; i++) {
          await stageRepository.createStagePhoto(
            {
              registrationId: freshReg.id,
              flowCode: stage.flowCode,
              stageCode: stage.stageCode,
              photoData: incomingPhotos[i]!,
              photoSequence: i + 1,
              cycleCount: freshReg.cycleCount,
              retryCounter: freshReg.retryCounter,
              takenAt: now,
              takenBy: user.username,
            },
            tx,
          )
        }
      }

      let randomCheck = false
      let baNumber: string | null = null

      if (settlesLabHold) {
        const grantingRole =
          grantingStationRole(user.roles, stage.stageCode, commodityCode) ?? 'lab_operator'

        const decisionRow = await settleLabHold(
          {
            registration: freshReg,
            stage,
            decisionStatus: input.status === 'approved' ? 'approved' : 'rejected',
            decisionSubmissionId: submission.id,
            submittedData: validatedPayload.data,
            remarks: resolvedRemarks,
            specStatus: resolvedSpecStatus,
            decidedByUsername: user.username,
            decidedByUserId: user.id,
            decidedRole: grantingRole,
            decidedVia: 'lab_station',
            decidedAt: now,
            cycleCount: freshReg.cycleCount,
            retryCounter: freshReg.retryCounter,
          },
          tx,
        )

        randomCheck = decisionRow.randomCheck
        baNumber = decisionRow.baNumber
      } else if (input.status === 'approved') {
        randomCheck = await approveStageOutcome(freshReg, stage, validatedPayload.data, tx)
      } else if (input.status === 'rejected') {
        await routeRejectedRegistration(freshReg, tx)
      } else if (input.status === 'hold') {
        if (stageConfig.hold_action === 'resample') {
          const targetCode = stageConfig.resample_target_stage_code ?? 'sampling'
          const targetStage = freshReg.flow.stages.find((s) => s.stageCode === targetCode)

          if (targetStage) {
            await stageRepository.updateRegistration(
              freshReg.id,
              {
                retryCounter: freshReg.retryCounter + 1,
                stageCode: targetStage.stageCode,
                status: 'ACTIVE',
                holdStageCode: null,
              },
              tx,
            )
          } else {
            await stageRepository.updateRegistration(
              freshReg.id,
              {
                status: 'ON_HOLD',
                holdStage: {
                  connect: {
                    flowCode_stageCode: {
                      flowCode: stage.flowCode,
                      stageCode: stage.stageCode,
                    },
                  },
                },
              },
              tx,
            )
          }
        } else {
          await stageRepository.updateRegistration(
            freshReg.id,
            {
              status: 'ON_HOLD',
              holdStage: {
                connect: {
                  flowCode_stageCode: {
                    flowCode: stage.flowCode,
                    stageCode: stage.stageCode,
                  },
                },
              },
            },
            tx,
          )

          if (stage.stageCode === 'lab' && resolvedSpecStatus === 'out_spec') {
            const ba = await createBeritaAcaraForHold(freshReg, stage, submission, user.name, tx)

            baNumber = ba.baNumber
          }
        }
      }

      return {
        random_check: randomCheck,
        ba_number: baNumber,
        submission: {
          submission_id: submission.id,
          registration_id: submission.registrationId,
          stage_code: submission.stageCode,
          status: submission.status,
          spec_status: submission.specStatus,
          submitted_data: safeJsonParse(submission.submittedData, {}),
          remarks: submission.remarks,
          submitted_by: submission.submittedBy,
          submitted_at: submission.submittedAt.toISOString(),
          cycle_count: submission.cycleCount,
          retry_counter: submission.retryCounter,
        },
      }
    })

    await journeyService.record({
      registrationId: registration.id,
      event: 'STAGE_SUBMITTED',
      source: 'MOBILE',
      fromStageCode: registration.stageCode,
      doneBy: user.id,
      actor: user.username,
      message: input.remarks ?? null,
      detail: {
        stageCode: stage.stageCode,
        status: input.status,
        specStatus: result.submission.spec_status,
        submissionId: result.submission.submission_id,
        randomCheck: result.random_check ?? null,
        baNumber: result.ba_number ?? null,
      },
    })

    return result
  },

  async latestForStage(registrationId: string, stageCode: string) {
    const registration = await stageRepository.findRegistrationWithFlow(registrationId)

    if (!registration) {
      throw new MobileApiError('Registration not found.', 404)
    }

    const stage = registration.flow.stages.find((s) => s.stageCode === stageCode)

    if (!stage) {
      throw new MobileApiError("Stage not found on this registration's flow.", 404)
    }

    const submission = await stageRepository.findLatestSubmissionForStageAttempt(
      registration.id,
      stage.flowCode,
      stage.stageCode,
      registration.cycleCount,
      registration.retryCounter,
    )

    if (!submission) {
      return null
    }

    const photos = await stageRepository.findAttemptPhotos(
      registration.id,
      stage.flowCode,
      stage.stageCode,
      registration.cycleCount,
      registration.retryCounter,
    )

    const holdDecision = await stageRepository.findDecisionBySubmissionId(submission.id)

    return {
      submission_id: submission.id,
      status: submission.status,
      spec_status: submission.specStatus,
      submitted_data: safeJsonParse(submission.submittedData, {}),
      remarks: submission.remarks,
      photos: photos.map((p) => `/api/manager/photos/${p.id}`),
      submitted_at: submission.submittedAt.toISOString(),
      cycle_count: submission.cycleCount,
      retry_counter: submission.retryCounter,
      stage_code: stage.stageCode,
      lab_hold_decision: holdDecision
        ? {
            decision_id: holdDecision.id,
            decision: holdDecision.decision,
            spec_status: holdDecision.specStatus,
            random_check: holdDecision.randomCheck,
            decided_by: holdDecision.decidedBy,
            decided_role: holdDecision.decidedRole,
            decided_via: holdDecision.decidedVia,
            decided_at: holdDecision.decidedAt.toISOString(),
            note: holdDecision.note,
            ba_number: holdDecision.baNumber,
            held_by: holdDecision.heldBy,
            held_at: holdDecision.heldAt ? holdDecision.heldAt.toISOString() : null,
          }
        : null,
    }
  },
}
