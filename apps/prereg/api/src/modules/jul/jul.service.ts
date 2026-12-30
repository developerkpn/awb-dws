import { t } from '@awb/i18n'
import type {
  JulApprovalChoices,
  JulDocument,
  JulRequestDetail,
  JulRequestSummary,
  SessionUser,
} from '@awb/contracts'
import { CustomError, NotFoundError } from '@awb/server-core'
import { businessDate, quantity, quantityText } from '../../lib/quantity'
import { licenseKey, plateKey } from '../../lib/master-data'
import sap from '../sap/sap.service'
import sapMaster from '../sap-master/sap-master.service'
import gateway from '../sap/sap.repository'
import staging from '../sap/sap-stage.repository'
import { documentSnapshot } from '../sap/sap.schema'
import repository from './jul.repository'
import type { SapOwner, StagePayload } from '../../types/sap'
import type {
  ApprovalBody,
  DraftBody,
  JulListQuery,
  JulScope,
  PreparedLine,
  StoredRequest,
} from '../../types/jul'

const internal = (user: SessionUser) => ['ADMIN', 'LOGISTIC', 'COMMERCIAL'].includes(user.role)

const reviewer = (user: SessionUser) =>
  user.role === 'ADMIN' || (user.role === 'LOGISTIC' && user.permissions.includes('prereg:approve'))

const assertReviewer = (user: SessionUser) => {
  if (!reviewer(user)) throw new CustomError(t('jul.logistics_approval_permission_required'), 403)
}

async function scope(user: SessionUser): Promise<JulScope> {
  if (!internal(user)) return { customerId: user.id }

  if (user.role === 'ADMIN') return {}

  const actor = await repository.user(user.id)

  return {
    plantIds: actor?.plants.map((plant) => plant.plantId) ?? [],
  }
}

async function owner(user: SessionUser, customerId?: string): Promise<SapOwner> {
  if (!internal(user) && customerId && customerId !== user.id)
    throw new CustomError(t('jul.use_your_own_customer_account'), 403)

  const id = internal(user) ? customerId : user.id

  if (!id) throw new CustomError(t('jul.choose_a_customer'), 422)

  const customer = await repository.user(id)

  if (!customer || customer.role.code !== 'CUSTOMER')
    throw new CustomError(t('jul.choose_an_active_customer'), 422)

  return {
    id: customer.id,
    username: customer.username,
    role: customer.role.code,
  }
}

async function checkPlant(user: SessionUser, plantId: string) {
  if (user.role === 'ADMIN') return

  const actor = await repository.user(user.id)

  if (!actor?.plants.some((plant) => plant.plantId === plantId))
    throw new CustomError(t('jul.this_plant_is_outside'), 403)
}

async function freshDocument(id: string, user: SessionUser, customer: SapOwner, sto?: string) {
  const cached = await repository.document(id)

  if (!cached || cached.customerId !== customer.id)
    throw new NotFoundError(t('common.document_not_found_2'))

  await checkPlant(user, cached.plantId)

  if (cached.plant.companyGroup !== 'DOWNSTREAM')
    throw new CustomError(t('jul.this_plant_is_not_configured'), 422)

  const prior = documentSnapshot.parse(cached.snapshot)

  const document = await sap.document(customer, cached.referenceDocument, sto)

  if (document.sapPlant !== prior.sapPlant || document.material !== prior.material)
    throw new CustomError(t('jul.sap_document_changed_refresh'), 409)

  await repository.cache(customer.id, cached.plantId, document)

  return {
    cached,
    document,
  }
}

async function modes() {
  const active = await repository.transportModes()

  if (!active.length) throw new CustomError(t('jul.no_transport_mode_is_active'), 422)

  return active.sort((a, b) => Number(b.code === 'T') - Number(a.code === 'T'))
}

async function prepare(
  body: DraftBody,
  user: SessionUser,
  customer: SapOwner,
  submitting: boolean,
): Promise<PreparedLine[]> {
  const documents = new Map<string, JulDocument>()
  const lines: PreparedLine[] = []

  for (const input of body.lines) {
    const key = input.documentId + ':' + (input.stoNumber ?? '')
    let document = documents.get(key)

    if (!document) {
      document = (await freshDocument(input.documentId, user, customer, input.stoNumber)).document
      documents.set(key, document)
    }

    if (!document.paid)
      throw new CustomError(
        t('jul.down_payment_short', { document: document.referenceDocument }),
        422,
      )

    const expected = document.incoterm1 === 'FRC' ? 'FRC_TO_LCO' : 'LCO'

    if (input.variant !== expected)
      throw new CustomError(t('jul.choose_the_matching_downstream_jul'), 422)

    if (expected !== 'LCO' && !document.stoNumber)
      throw new CustomError(t('jul.this_variant_requires_an_associated'), 422)

    if (!(await modes()).some((mode) => mode.code === input.mediaTransport))
      throw new CustomError(t('jul.transport_mode_is_not_active'), 422)

    if (quantity(input.quantity) <= 0n)
      throw new CustomError(t('jul.enter_a_positive_quantity'), 422)

    let driverName: string | null = null

    if (submitting) {
      if (!input.driverLicenseNumber || !input.vehiclePlateNumber || !input.loadingDate)
        throw new CustomError(t('jul.complete_driver_vehicle_and_loading'), 422)

      if (input.loadingDate < businessDate())
        throw new CustomError(t('jul.loading_date_cannot_be'), 422)

      const driver = await sapMaster.driver(customer, input.driverLicenseNumber)

      if (!driver) throw new CustomError(t('jul.driver_license_is_not_registered'), 422)

      driverName = driver.name

      if (!(await sapMaster.vehicle(customer, input.vehiclePlateNumber)))
        throw new CustomError(t('jul.vehicle_is_not_registered'), 422)
    }

    lines.push({
      id: input.id,
      documentId: input.documentId,
      documentSnapshot: document,
      variant: input.variant,
      stoNumber: input.variant === 'FRC_TO_LCO' ? document.stoNumber : null,
      driverLicenseNumber: input.driverLicenseNumber ? licenseKey(input.driverLicenseNumber) : null,
      driverName,
      vehiclePlateNumber: input.vehiclePlateNumber ? plateKey(input.vehiclePlateNumber) : null,
      quantity: quantityText(quantity(input.quantity)),
      loadingDate: input.loadingDate ? new Date(input.loadingDate) : null,
      mediaTransport: input.mediaTransport,
      remark: input.remark || null,
    })
  }

  if (
    !body.isMulti &&
    new Set(lines.map((line) => line.documentSnapshot.referenceDocument)).size > 1
  )
    throw new CustomError(t('jul.a_jul_registration_covers_one'), 422)

  if (body.isMulti) {
    if (lines.some((line) => line.variant !== 'LCO'))
      throw new CustomError(t('jul.multi_do_trips'), 422)

    if (lines.length < 2) throw new CustomError(t('jul.a_multi_do_trip_requires'), 422)

    if (new Set(lines.map((line) => line.documentSnapshot.referenceDocument)).size !== lines.length)
      throw new CustomError(t('jul.cannot_request_the_same_delivery'), 422)

    if (new Set(lines.map((line) => line.documentSnapshot.sapPlant)).size > 1)
      throw new CustomError(t('jul.all_delivery_orders'), 422)

    const first = lines[0]!

    if (
      lines.some(
        (line) =>
          line.driverLicenseNumber !== first.driverLicenseNumber ||
          line.vehiclePlateNumber !== first.vehiclePlateNumber ||
          line.loadingDate?.getTime() !== first.loadingDate?.getTime() ||
          line.mediaTransport !== first.mediaTransport,
      )
    )
      throw new CustomError(t('jul.all_delivery_orders_in_a_multi'), 422)
  }

  return lines
}

function summary(row: {
  id: string
  number: string
  status: string
  version: number
  customer: { id: string; name: string; username: string }
  isMulti: boolean
  createdAt: Date
  lines: { status: string; document: { referenceDocument: string } }[]
}): JulRequestSummary {
  return {
    id: row.id,
    number: row.number,
    status: row.status as JulRequestSummary['status'],
    version: row.version,
    customer: row.customer,
    documents: [...new Set(row.lines.map((line) => line.document.referenceDocument))],
    lineCount: row.lines.length,
    completedCount: row.lines.filter((line) => line.status === 'COMPLETED').length,
    createdAt: row.createdAt.toISOString(),
    isMulti: row.isMulti,
  }
}

/** A truck may go to the plant once its loading note exists; a multi-DO trip once all of them do. */
const hasLoadingNote = (line: { status: string; loadingNoteNumber: string | null }) =>
  line.status === 'COMPLETED' && !!line.loadingNoteNumber

function detail(row: StoredRequest, user: SessionUser): JulRequestDetail {
  const tripCode =
    row.isMulti && row.lines.length && row.lines.every(hasLoadingNote) ? row.truckCode : null

  return {
    ...summary(row),
    jobs: row.jobs.map((job) => ({
      id: job.id,
      status: job.status,
      error: job.error,
      canResume:
        reviewer(user) &&
        job.operatorUsername === user.username &&
        !job.triggerStartedAt &&
        ['QUEUED', 'STAGE_FAILED'].includes(job.status),
    })),
    lines: row.lines.map((line) => {
      const snapshot = documentSnapshot.parse(line.documentSnapshot)

      return {
        id: line.id,
        documentId: line.documentId,
        referenceDocument: snapshot.referenceDocument,
        contractNumber: snapshot.contractNumber,
        material: snapshot.material,
        description: snapshot.description,
        plantName: line.document.plant.name,
        sapPlant: snapshot.sapPlant,
        uom: snapshot.uom,
        variant: line.variant as JulRequestDetail['lines'][number]['variant'],
        stoNumber: line.stoNumber,
        driverLicenseNumber: line.driverLicenseNumber,
        driverName: line.driverName,
        vehiclePlateNumber: line.vehiclePlateNumber,
        quantity: line.quantity.toString(),
        loadingDate: line.loadingDate?.toISOString().slice(0, 10) ?? null,
        mediaTransport: line.mediaTransport,
        remark: line.remark,
        status: line.status as JulRequestDetail['lines'][number]['status'],
        loadingNoteNumber: line.loadingNoteNumber,
        sapError: line.sapError,
        factoryStorage: line.factoryStorage,
        otherStorage: line.otherStorage,
        factoryValuation: line.factoryValuation,
        otherValuation: line.otherValuation,
        jobId: line.jobId,
        truckCode: row.isMulti ? tripCode : hasLoadingNote(line) ? line.truckCode : null,
      }
    }),
    history: row.history.map((entry) => ({
      id: entry.id,
      action: entry.action,
      reason: entry.reason,
      actor: entry.actor?.name ?? null,
      createdAt: entry.createdAt.toISOString(),
    })),
  }
}

async function stored(id: string, user: SessionUser) {
  const row = await repository.find(id, await scope(user))

  if (!row) throw new NotFoundError(t('jul.jul_registration_not_found'))

  return row
}

async function choices(documentId: string, user: SessionUser): Promise<JulApprovalChoices> {
  assertReviewer(user)
  const cached = await repository.document(documentId)

  if (!cached) throw new NotFoundError(t('common.document_not_found_2'))

  await checkPlant(user, cached.plantId)

  const snapshot = (await freshDocument(documentId, user, await owner(user, cached.customerId)))
    .document

  const balance = await repository.balance(snapshot)
  const rule = await repository.rules(cached.plantId, snapshot.material, snapshot.incoterm1)

  if (!rule) throw new CustomError(t('jul.storage_and_valuation_rules'), 422)

  return {
    factoryStorage: [
      {
        code: rule.factoryStorage,
        name: rule.factoryStorage,
      },
    ],
    paymentEligible: snapshot.paid,
    availableQuantity: quantityText(balance.available),
    reservedQuantity: quantityText(balance.reserved),
    heldQuantity: quantityText(balance.held),
    uom: snapshot.uom,
    otherStorage: [
      {
        code: rule.otherStorage,
        name: rule.otherStorage,
      },
    ],
    factoryValuation: [rule.factoryValuation],
    otherValuation: [rule.otherValuation],
    factoryBatch: snapshot.company,
    otherBatch: snapshot.referenceDocument,
  }
}

async function reconcileJob(id: string) {
  const job = await repository.job(id)

  if (!job || !job.triggerStartedAt || ['COMPLETED', 'FAILED'].includes(job.status)) return

  const results = await staging.results(job.lines.map((line) => line.id))

  await staging.acknowledge(results)
  await repository.reconcile(id, results)
}

async function runJob(id: string, password?: string) {
  const job = await repository.job(id)

  if (!job) throw new NotFoundError(t('jul.sap_job_not_found'))

  if (job.triggerStartedAt) {
    await reconcileJob(id)

    return
  }

  if (!password) throw new CustomError(t('jul.enter_your_sap_password'), 422)

  if (!(await repository.claimStage(id)))
    throw new CustomError(t('jul.this_job_is_already_being'), 409)

  try {
    await staging.stage(job.payload as unknown as StagePayload[])
  } catch {
    await repository.stageFailed(id)

    return
  }

  if (!(await repository.markTrigger(id))) return

  try {
    await gateway.trigger(job.operatorUsername, password)
  } catch {
    await repository.uncertain(id)
  }

  await reconcileJob(id).catch(() => undefined)
}

export default {
  async configuration(user: SessionUser) {
    return {
      customers: internal(user) ? await repository.customers() : [],
      canReview: reviewer(user),
    }
  },
  async references(user: SessionUser, customerId?: string) {
    const customer = await owner(user, customerId)
    const references = await sap.references(customer)
    const slips: { reference: string; incoterm1: string; sapPlant: string }[] = []

    for (let index = 0; index < references.length; index += 5)
      for (const [offset, slip] of (
        await Promise.all(
          references
            .slice(index, index + 5)
            .map((reference) => sap.slip(customer, reference).catch(() => null)),
        )
      ).entries())
        if (slip && ['LCO', 'FRC'].includes(slip.incoterm1))
          slips.push({
            ...slip,
            reference: references[index + offset]!,
          })

    const downstream = await repository.downstreamPlants([
      ...new Set(slips.map((slip) => slip.sapPlant)),
    ])

    return slips.filter((slip) => downstream.has(slip.sapPlant)).map((slip) => slip.reference)
  },
  async lookup(
    user: SessionUser,
    customerId: string | undefined,
    q: string,
    type: 'drivers' | 'vehicles',
  ) {
    const customer = await owner(user, customerId)

    return type === 'drivers'
      ? sapMaster.searchDrivers(customer, q)
      : sapMaster.searchVehicles(customer, q)
  },
  async document(
    user: SessionUser,
    customerId: string | undefined,
    reference: string,
    sto?: string,
  ) {
    const customer = await owner(user, customerId)
    const snapshot = await sap.document(customer, reference, sto)
    const plant = await repository.plant(snapshot)

    if (!plant) throw new CustomError(t('jul.map_this_sap_plant'), 422)

    if (!['LCO', 'FRC'].includes(snapshot.incoterm1) || plant.companyGroup !== 'DOWNSTREAM')
      throw new CustomError(t('jul.this_document_is_outside_downstream'), 422)

    await checkPlant(user, plant.id)
    const cached = await repository.cache(customer.id, plant.id, snapshot)
    const balance = await repository.balance(snapshot)

    return {
      ...snapshot,
      id: cached.id,
      plantId: plant.id,
      plantName: plant.name,
      reservedQuantity: quantityText(balance.reserved),
      heldQuantity: quantityText(balance.held),
      availableQuantity: quantityText(balance.available),
      sapOutstandingQuantity: quantityText(
        quantity(snapshot.contractQuantity) -
          quantity(snapshot.sapUsedQuantity) +
          quantity(snapshot.deletedQuantity),
      ),
      transportModes: await modes(),
    }
  },
  async list(query: JulListQuery, user: SessionUser) {
    const result = await repository.list(query, await scope(user))

    return {
      items: result.rows.map(summary),
      total: result.total,
      page: query.page,
      limit: query.limit,
    }
  },
  async stos(user: SessionUser, customerId: string | undefined, reference: string) {
    return sap.stos(await owner(user, customerId), reference)
  },
  async get(id: string, user: SessionUser) {
    return detail(await stored(id, user), user)
  },
  async save(body: DraftBody, user: SessionUser, id?: string) {
    if (id) {
      const prior = await stored(id, user)

      if (body.customerId && body.customerId !== prior.customerId)
        throw new CustomError(t('jul.the_customer_cannot_be_changed'), 422)

      if (body.isMulti !== undefined && body.isMulti !== prior.isMulti)
        throw new CustomError(t('jul.the_registration_mode_cannot_be'), 422)

      body = {
        ...body,
        customerId: prior.customerId,
        isMulti: prior.isMulti,
      }

      if (!body.version) throw new CustomError(t('jul.reload_the_draft_before_saving'), 409)
    }

    const customer = await owner(user, body.customerId)
    const lines = await prepare(body, user, customer, false)

    const saved = await repository.save(
      customer.id,
      user.id,
      lines,
      id,
      body.version,
      Boolean(body.isMulti),
    )

    return this.get(saved, user)
  },
  async submit(id: string, version: number, user: SessionUser) {
    const row = await stored(id, user)
    const customer = await owner(user, row.customerId)

    const lines = await prepare(
      {
        customerId: row.customerId,
        isMulti: row.isMulti,
        lines: row.lines.map((line) => ({
          id: line.id,
          documentId: line.documentId,
          variant: line.variant as DraftBody['lines'][number]['variant'],
          stoNumber: line.stoNumber ?? undefined,
          driverLicenseNumber: line.driverLicenseNumber ?? undefined,
          vehiclePlateNumber: line.vehiclePlateNumber ?? undefined,
          quantity: line.quantity.toString(),
          loadingDate: line.loadingDate?.toISOString().slice(0, 10),
          mediaTransport: line.mediaTransport as DraftBody['lines'][number]['mediaTransport'],
          remark: line.remark ?? undefined,
        })),
      },
      user,
      customer,
      true,
    )

    await repository.submit(id, version, user.id, lines)

    return this.get(id, user)
  },
  async cancel(id: string, version: number, reason: string, user: SessionUser) {
    await stored(id, user)
    await repository.cancel(id, version, user.id, reason)

    return this.get(id, user)
  },
  choices,
  async approve(id: string, body: ApprovalBody, user: SessionUser) {
    assertReviewer(user)

    if (!body.sapPassword) throw new CustomError(t('jul.enter_your_sap_password'), 422)

    const row = await stored(id, user)

    if (row.isMulti) {
      const reviewable = row.lines
        .filter((line) => ['SUBMITTED', 'SAP_RETRY'].includes(line.status))
        .map((line) => line.id)

      if (
        reviewable.length !== body.lines.length ||
        !reviewable.every((lineId) => body.lines.some((input) => input.id === lineId))
      )
        throw new CustomError(t('jul.approve_all_pending_delivery_orders'), 422)
    }

    const customer = await owner(user, row.customerId)
    const lines: PreparedLine[] = []
    const payloads: StagePayload[] = []

    for (const input of body.lines) {
      const line = row.lines.find((item) => item.id === input.id)

      if (!line || !['SUBMITTED', 'SAP_RETRY'].includes(line.status))
        throw new CustomError(t('jul.select_submitted_or_retryable_lines'), 409)

      const document = (
        await freshDocument(line.documentId, user, customer, line.stoNumber ?? undefined)
      ).document

      if (!document.paid)
        throw new CustomError(
          t('jul.down_payment_now_short', { document: document.referenceDocument }),
          422,
        )

      if (!line.loadingDate || line.loadingDate.toISOString().slice(0, 10) < businessDate())
        throw new CustomError(t('jul.loading_date'), 422)

      const rule = await choices(line.documentId, user)

      if (
        !rule.factoryStorage.some((item) => item.code === input.factoryStorage) ||
        !rule.otherStorage.some((item) => item.code === input.otherStorage) ||
        !rule.factoryValuation.includes(input.factoryValuation) ||
        !rule.otherValuation.includes(input.otherValuation)
      )
        throw new CustomError(t('jul.storage_or_valuation_does_not'), 422)

      const planned = line.quantity.toString().split('.')[0]!
      const loadingNoteType = await repository.loadingNoteType(document.incoterm1)

      if (!loadingNoteType)
        throw new CustomError(t('jul.no_loading_note_type', { incoterm: document.incoterm1 }), 422)

      lines.push({
        ...line,
        documentSnapshot: document,
        quantity: planned,
      })

      const isSto = Boolean(line.stoNumber)

      payloads.push({
        HEAD_ID: row.id,
        DET_ID: line.id,
        BUKRS: document.company,
        UPLOADID: '1',
        DOTYPE: loadingNoteType,
        ITEMRULE: isSto && document.transportType === 'M' ? '6A' : document.itemRule,
        VBELN_REF: document.referenceDocument,
        EBELN_REF: line.stoNumber,
        POSNR: '000010',
        CREDAT: line.loadingDate.toISOString().slice(0, 10),
        MATNR: document.material,
        PLN_LFIMG: planned,
        DWERKS: document.sapPlant,
        DLGORT: input.factoryStorage,
        RWERKS: document.sapPlant,
        RLGORT: input.otherStorage,
        ZZTRANSP_TYPE: line.mediaTransport,
        WANGKUTAN: '',
        WNOSIM: line.driverLicenseNumber!,
        WNOPOLISI: line.vehiclePlateNumber!,
        L_LFIMG: 0,
        OP_LFIMG: 0,
        DOPLINE: '0000',
        VSLCD: '',
        VOYNR: '',
        DCHARG_1: input.factoryBatch,
        RCHARG_1: input.otherBatch,
        RBWTAR_1: input.otherValuation,
        DBWTAR: input.factoryValuation,
        CREATE_BY: user.id,
        CREATE_AT: new Date().toISOString(),
        ISACTIVE: 'TRUE',
        FLAG: line.status === 'SAP_RETRY' ? 'U' : 'I',
        ISRETRIVEDBYSAP: 'FALSE',
        USERSAP: user.username,
        ...(row.isMulti ? { IS_MULTI: 1 } : {}),
      })
    }

    const job = await repository.approve(id, body.version, user.id, user.username, lines, payloads)

    await runJob(job.id, body.sapPassword)

    return this.get(id, user)
  },
  async reconcile(id: string, user: SessionUser) {
    const row = await stored(id, user)

    for (const jobId of new Set(
      row.lines.map((line) => line.jobId).filter((id): id is string => Boolean(id)),
    ))
      await reconcileJob(jobId)

    return this.get(id, user)
  },
  async resume(id: string, jobId: string, password: string | undefined, user: SessionUser) {
    assertReviewer(user)
    const row = await stored(id, user)
    const job = await repository.job(jobId)

    if (!job || job.registrationId !== row.id || job.operatorUsername !== user.username)
      throw new NotFoundError(t('jul.your_sap_job_was_not'))

    await runJob(jobId, password)

    return this.get(id, user)
  },
  async hold(id: string, amount: string, reason: string, user: SessionUser) {
    assertReviewer(user)
    const cached = await repository.document(id)

    if (!cached) throw new NotFoundError(t('common.document_not_found_2'))

    const customer = await owner(user, cached.customerId)
    const document = (await freshDocument(id, user, customer)).document

    await repository.hold(document, user.id, amount, reason)

    return { updated: true }
  },
  async tick() {
    await repository.recoverStages()
    for (const job of await repository.due()) await reconcileJob(job.id).catch(() => undefined)
    const cutoff = new Date(businessDate())

    cutoff.setUTCDate(cutoff.getUTCDate() - 7)
    await repository.expire(cutoff)
  },
}
