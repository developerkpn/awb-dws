import { t } from '@awb/i18n'
import { statusText } from '../../lib/status-text'
import {
  isPreregTruckCode,
  registrationPhaseOf,
  registrationPhases,
  type RegistrationCardStatus,
  type RegistrationCounts,
  type RegistrationCreateData,
  type DoQualityList,
  type LoadingNoteList,
  type LoadingNoteOption,
  type RegistrationCreated,
  type RegistrationListItem,
  type RegistrationListResult,
  type PreregTruck,
  type RegistrationLookup,
  type RegistrationSettings,
  type RegistrationStatus,
  type WeighingType,
} from '@awb/contracts'
import type { RegistrationCheckedOut } from '@awb/contracts'
import type { SapRow } from '../../types/master'
import type {
  DecodedPhoto,
  FlowPlacement,
  ListedRegistration,
  RegistrationListFilter,
  ResolvedDoLine,
  ResolvedRegistration,
} from '../../types/registration'
import { CustomError, NotFoundError, ValidationError } from '@awb/server-core'
import { env } from '../../config/env'
import { isSapConfigured, odataLiteral, sapCollection, sapUrl } from '../../lib/sap'
import driverBlacklistService from '../driver-blacklist/driver-blacklist.service'
import journeyService from '../journey/journey.service'
import { plate } from '../master/master.mappers'
import masterService from '../master/master.service'
import upstreamService from '../upstream/upstream.service'
import preregService from '../prereg/prereg.service'
import { preregPrefill, upstreamPrefill } from './registration.prefill'
import repository from './registration.repository'

const iso = (value: Date | null) => (value ? value.toISOString() : null)

// Every truck unloads or loads at REF; the operator does not pick it (owner 2026-12-18, K-133).
const DESTINATION_CODE = 'REF'

function present(row: ListedRegistration): RegistrationListItem {
  return {
    id: row.id,
    number: row.number,
    cardNumber: row.cardNumber,
    queueTicketNumber: row.queueTicketNumber,
    registeredAt: row.registeredAt.toISOString(),
    referenceNumber: row.referenceNumber,
    checkedOutBy: row.checkedOutBy?.name ?? null,
    checkedOutAt: iso(row.checkedOutAt),
    plateNumber: row.plateNumber,
    tankerNumber: row.tankerNumber,
    licenseNumber: row.licenseNumber,
    driverName: row.driverName,
    transporterCode: row.transporterCode,
    transporterName: row.transporterName,
    weighingType: row.weighingType as WeighingType,
    otherPartyNet: row.otherPartyNet?.toString() ?? null,
    deliveryNote: row.deliveryNote,
    sealNumber: row.sealNumber,
    ticketRemark: row.ticketRemark,
    createdBy: row.createdBy.name,
    createdAt: row.createdAt.toISOString(),
    revisedBy: row.revisedBy?.name ?? null,
    revisedAt: iso(row.revisedAt),
    cancelledBy: row.cancelledBy?.name ?? null,
    cancelledAt: iso(row.cancelledAt),
    status: row.status as RegistrationStatus,
    hasDriverPhoto: row.photos.some((photo) => photo.kind === 'DRIVER'),
    hasTicket: row.weighing?.status === 'COMPLETED',
    flow: {
      code: row.flow.code,
      name: row.flow.name,
    },
    stage: {
      code: row.stage.stageCode,
      name: row.stage.name,
      step: row.stage.stepOrder,
      steps: row.flow._count.stages,
    },
    dos: row.dos,
    destinationCode: row.destinationCode,
  }
}

// Unique-key races on the running number and SQL Server deadlocks are safe to retry.
const retryable = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error.code === 'P2002' || error.code === 'P2034')

/** The contract checked the data URL; this checks that the bytes really are a JPEG. */
function decodePhoto(dataUrl: string): DecodedPhoto {
  const content = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')

  if (content[0] !== 0xff || content[1] !== 0xd8 || content[2] !== 0xff)
    throw new ValidationError({
      driverPhoto: [t('registration.the_driver_photo_is_not')],
    })

  return {
    mimeType: 'image/jpeg',
    content,
  }
}

/**
 * The form is pick-only: every code must be an active SAP master row. Names, and the DO details,
 * are taken from the masters rather than from what the client sent; the transaction type decides
 * whether a loading note and a tanker are required. The truck gets one QC set, the QC list of its
 * first DO's commodity, kept on that DO as WB.NET does; the client only sends the estate values.
 * The card must not be held by a truck that is still in the plant.
 */
async function withMasters(data: RegistrationCreateData): Promise<ResolvedRegistration> {
  const plateNumber = plate(data.plateNumber) ?? ''
  const doNumbers = data.dos.map((line) => line.doNumber)
  const firstDo = doNumbers[0]

  const [masters, qualityLists, cardHolder, blacklisted, staffCard, codeHolder, preregStatus] =
    await Promise.all([
      masterService.forRegistration({
        plateNumber,
        licenseNumber: data.licenseNumber || null,
        transporterCode: data.transporterCode || null,
        tankerNumber: data.tankerNumber || null,
        doNumbers,
      }),
      masterService.qualityLists(firstDo ? [firstDo] : []),
      repository.holderOfCard(data.cardNumber),
      data.licenseNumber
        ? driverBlacklistService.findActiveBlacklistByLicense(data.licenseNumber)
        : Promise.resolve(null),
      repository.staffCard(data.cardNumber),
      data.source !== 'MANUAL' ? repository.holderOfCode(data.sourceCode) : Promise.resolve(null),
      data.source === 'PREREG' ? preregService.localStatus(data.sourceCode) : Promise.resolve(null),
    ])

  const errors: Record<string, string[]> = {}
  const fail = (field: string, message: string) => (errors[field] ??= []).push(message)

  const blacklistMatch =
    blacklisted ??
    (masters.driver?.isBlacklisted
      ? {
          licenseNumber: masters.driver.licenseNumber,
          driverName: masters.driver.name,
          remarks: t('registration.the_driver_is_blacklisted'),
        }
      : null)

  if (blacklistMatch) {
    const baseMsg = t('registration.the_driver_with_licence', {
      licenseNumber: blacklistMatch.licenseNumber,
      driverName: blacklistMatch.driverName,
    })

    const message = blacklistMatch.remarks
      ? t('registration.reason', {
          baseMsg,
          remarks: blacklistMatch.remarks,
        })
      : baseMsg

    fail('licenseNumber', message)
  }

  if (!masters.vehicle) fail('plateNumber', t('registration.truck_plate_is_not'))

  if (env.REGISTRATION_QUEUE_TICKET === 'required' && !data.queueTicketNumber)
    fail('queueTicketNumber', t('registration.enter_the_queue_ticket_number'))

  if (staffCard)
    fail(
      'cardNumber',
      staffCard.isSecurityCard
        ? t('registration.card_is_security', { cardNumber: data.cardNumber })
        : t('registration.card_is_bypass', { cardNumber: data.cardNumber }),
    )

  if (cardHolder)
    fail(
      'cardNumber',
      t('registration.card_is_still_with_finish', {
        cardNumber: data.cardNumber,
        number: cardHolder.number,
        plateNumber: cardHolder.plateNumber,
      }),
    )

  if (codeHolder)
    fail(
      'sourceCode',
      t('registration.code_is_already_on', {
        sourceCode: data.sourceCode,
        number: codeHolder.number,
        plateNumber: codeHolder.plateNumber,
      }),
    )

  if (preregStatus === 'CANCELLED')
    fail(
      'sourceCode',
      t('registration.truck_was_cancelled_in_pre', { sourceCode: data.sourceCode }),
    )

  if (data.licenseNumber && !masters.driver)
    fail('licenseNumber', t('registration.driver_licence_is_not'))

  // A staging ticket may carry the sending plant's own transporter code (K-154).
  if (data.transporterCode && !masters.transporter && data.source !== 'UPSTREAM')
    fail('transporterCode', t('registration.transporter_is_not'))

  if (data.tankerNumber && !masters.tanker) fail('tankerNumber', t('registration.tanker_is_not'))

  const contracts = new Map(masters.contracts.map((row) => [row.doNumber, row]))
  const { names } = masters
  // An unknown first DO already fails above, so its QC values are not checked against an empty list.
  const qualityList = firstDo ? qualityLists.get(firstDo) : undefined
  const qualityItems = qualityList?.items ?? []

  const estateValues = new Map(data.qualities.map((quality) => [quality.code, quality.estateValue]))

  for (const code of estateValues.keys()) {
    if (qualityList && !qualityItems.some((item) => item.code === code))
      fail(
        'qualities',
        t('common.qc_is_not', {
          code,
          doNumber: qualityList.doNumber,
        }),
      )
  }

  const dos = data.dos.map((line, index): ResolvedDoLine => {
    const contract = contracts.get(line.doNumber)

    if (!contract) {
      fail('dos', t('registration.do_is_not', { doNumber: line.doNumber }))

      return {
        ...line,
        soItem: '',
        stoNumber: '',
        quantityKg: '',
        loadingNotePlannedKg: '',
        overDeliveryPercent: '',
        sapOverDeliveryPercent: '',
        qualities: [],
      }
    }

    if (contract.isClosed) fail('dos', t('registration.do_is_closed', { doNumber: line.doNumber }))

    const estateName = contract.estateCode ? names.estate.get(contract.estateCode) : undefined

    const resolved = {
      ...line,
      transactionCode: contract.transactionCode,
      transactionName: names.transactionType.get(contract.transactionCode) ?? '',
      poNumber: contract.poNumber ?? '',
      poItem: contract.poItem ?? '',
      commodityCode: contract.commodityCode ?? '',
      commodityName: (contract.commodityCode && names.commodity.get(contract.commodityCode)) || '',
      contractNumber: contract.contractNumber ?? '',
      relationCode: contract.relationCode ?? '',
      relationName: (contract.relationCode && names.relation.get(contract.relationCode)) || '',
      transporterCode: contract.transporterCode ?? '',
      estate: estateName ?? contract.estateCode ?? '',
      // PI/SI comes from the DO but the operator may correct it, as in WB.NET.
      piNumber: line.piNumber || contract.piNumber || '',
      soItem: contract.soItem ?? '',
      stoNumber: contract.stoNumber ?? '',
      quantityKg: contract.quantityKg?.toString() ?? '',
      loadingNotePlannedKg: '',
      overDeliveryPercent: contract.transactionCode === 'JUL' ? line.overDeliveryPercent : '',
      sapOverDeliveryPercent: '',
      qualities:
        index === 0
          ? qualityItems.map((item) => ({
              ...item,
              estateValue: estateValues.get(item.code) ?? '',
            }))
          : [],
    }

    const code = resolved.transactionCode

    // The contract decides the transaction type, so check the loading-note rule again.
    if (!resolved.loadingNoteNumber) {
      if (code === 'JUL') fail('dos', t('common.enter_the_loading_note'))
      else if (names.transactionRule.get(code)?.requiresLoadingNote)
        fail(
          'dos',
          t('registration.transaction_type_needs_a_loading', {
            code,
            doNumber: line.doNumber,
          }),
        )
    }

    return resolved
  })

  if (new Set(dos.map((line) => line.transactionCode)).size > 1)
    fail('dos', t('common.all_po_do_entries'))

  const tankerType = dos.find(
    (line) => names.transactionRule.get(line.transactionCode)?.requiresTanker,
  )?.transactionCode

  if (tankerType && !data.tankerNumber)
    fail('tankerNumber', t('registration.transaction_type_needs_the_tanker', { tankerType }))

  if (Object.keys(errors).length) throw new ValidationError(errors)

  const checked = await withSapLoadingNotes(dos, contracts, fail)

  if (Object.keys(errors).length) throw new ValidationError(errors)

  return {
    ...data,
    // A plant without a queue does not keep a ticket the client may still send.
    queueTicketNumber: env.REGISTRATION_QUEUE_TICKET === 'off' ? '' : data.queueTicketNumber,
    sourceCode: data.source === 'MANUAL' ? '' : data.sourceCode,
    plateNumber,
    driverName: masters.driver?.name ?? data.driverName,
    transporterName:
      masters.transporter?.name ?? (data.transporterCode ? '' : data.transporterName),
    destinationCode: DESTINATION_CODE,
    destinationName: null,
    dos: checked,
  }
}

/**
 * The flow comes from the transaction type, unless every DO's commodity has its own flow (FAME).
 * Saving the form completes Registration In, so the truck starts at the next stage.
 */
async function placeInFlow(dos: RegistrationCreateData['dos']): Promise<FlowPlacement> {
  const transactionCode = dos[0]?.transactionCode ?? ''
  const commodities = dos.map((line) => line.commodityCode)

  const rules = await repository.flowRules(transactionCode, [
    ...new Set(commodities.filter(Boolean)),
  ])

  const commodityFlow = (code: string) =>
    (
      rules.find(
        (rule) => rule.commodityCode === code && rule.transactionCode === transactionCode,
      ) ?? rules.find((rule) => rule.commodityCode === code && rule.transactionCode === null)
    )?.flowCode

  const byCommodity = commodities.map((code) => (code ? commodityFlow(code) : undefined))

  const flowCode =
    byCommodity[0] && byCommodity.every((code) => code === byCommodity[0])
      ? byCommodity[0]
      : rules.find((rule) => rule.transactionCode === transactionCode && !rule.commodityCode)
          ?.flowCode

  if (!flowCode)
    throw new ValidationError({
      dos: [t('registration.no_plant_flow_is_set', { transactionCode })],
    })

  const stages = await repository.flowStages(flowCode)
  const registIn = stages.findIndex((stage) => stage.stageCode === 'regist_in')
  const start = stages[registIn + 1] ?? stages[0]

  if (!start) throw new Error(t('registration.flow_has_no_stages', { flowCode }))

  return {
    flowCode,
    stageCode: start.stageCode,
  }
}

/** The SAP sales order of a DO: its SO, or the "1001100205" of a "1001100205/10" DO number. */
function salesDocumentOf(contract: { doNumber: string; soNumber: string | null }) {
  const so = contract.soNumber?.trim().toUpperCase() ?? ''

  if (/^[0-9A-Z]{1,10}$/.test(so)) return so

  return /^(\d{10})(\/\d+)?$/.exec(contract.doNumber)?.[1] ?? null
}

const sapText = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const sapKg = (value: unknown) => Number(value) || 0

/** The loading notes of a sales order that SAP has not deleted, by number. */
async function openLoadingNotes(salesDocument: string) {
  const [deletedRows, rows] = await Promise.all([
    sapCollection(sapUrl('DOTRXDELETESet', `VbelnRef eq ${odataLiteral(salesDocument)}`)),
    sapCollection(sapUrl('OUTDELIVSet', `Vbeln eq ${odataLiteral(salesDocument)}`)),
  ])

  const deleted = new Set(deletedRows.map((row) => sapText(row.Zdconr)))
  const found = new Map<string, SapRow>()

  for (const row of rows) {
    const number = sapText(row.Zdconr)

    if (number && !deleted.has(number) && !found.has(number)) found.set(number, row)
  }

  return found
}

/** A sales order's over-delivery tolerance in % (`ZSLIPSet.UebtoInv`), 0 when SAP has none. */
async function sapOverDeliveryPercent(salesDocument: string) {
  const slips = await sapCollection(sapUrl('ZSLIPSet', `Vbeln eq ${odataLiteral(salesDocument)}`))

  return sapKg(slips[0]?.UebtoInv)
}

/**
 * A sales order's open loading notes and its over-delivery tolerance in % (`UebtoInv`, 0 when SAP
 * has none); null when SAP cannot be reached, as the operator then types the note (K-64).
 */
async function sapOrder(salesDocument: string) {
  try {
    const [notes, overDeliveryPercent] = await Promise.all([
      openLoadingNotes(salesDocument),
      sapOverDeliveryPercent(salesDocument),
    ])

    return {
      salesDocument,
      notes,
      overDeliveryPercent,
    }
  } catch (error) {
    if (error instanceof CustomError && error.statusCode === 502) return null

    throw error
  }
}

/**
 * A sale's loading note must be open and unweighed in SAP and on no other truck. Its plan and the
 * DO's tolerance are kept for the weigh-out limit; without a SAP account (dev, tests) nothing is read.
 */
async function withSapLoadingNotes(
  dos: ResolvedDoLine[],
  contracts: Map<string, { doNumber: string; soNumber: string | null }>,
  fail: (field: string, message: string) => void,
): Promise<ResolvedDoLine[]> {
  const sales = dos.filter((line) => line.transactionCode === 'JUL' && line.loadingNoteNumber)

  if (!sales.length || !isSapConfigured()) return dos

  const numbers = sales.map((line) => line.loadingNoteNumber)
  const twice = numbers.find((number, index) => numbers.indexOf(number) !== index)

  if (twice) fail('dos', t('registration.loading_note_is_on_two', { twice }))

  const documents = new Map<string, string>()

  for (const line of sales) {
    const contract = contracts.get(line.doNumber)
    const document = contract && salesDocumentOf(contract)

    if (document) documents.set(line.doNumber, document)
    else fail('dos', t('registration.do_has_no_sap_sales', { doNumber: line.doNumber }))
  }

  const [holders, orders] = await Promise.all([
    repository.loadingNoteHolders(numbers),
    Promise.all([...new Set(documents.values())].map(sapOrder)),
  ])

  const byDocument = new Map(
    orders.flatMap((order) => (order ? [[order.salesDocument, order] as const] : [])),
  )

  return dos.map((line) => {
    const number = line.loadingNoteNumber

    if (line.transactionCode !== 'JUL' || !number) return line

    const heldBy = holders.get(number)

    if (heldBy)
      fail(
        'dos',
        t('registration.loading_note_is_already_on', {
          number,
          number2: heldBy.number,
          plateNumber: heldBy.plateNumber,
        }),
      )

    // Without SAP the plan is unknown; the DO remainder limits the weigh-out instead.
    const order = byDocument.get(documents.get(line.doNumber) ?? '')

    if (!order) return line

    const note = order.notes.get(number)
    const plannedKg = sapKg(note?.PlnLfimg)

    if (!note)
      fail(
        'dos',
        t('registration.loading_note_is_not', {
          number,
          doNumber: line.doNumber,
        }),
      )
    else if (sapKg(note.LLfimg) > 0)
      fail('dos', t('registration.loading_note_was_already_weighed', { number }))
    else if (plannedKg <= 0) fail('dos', t('registration.loading_note_has_no_planned', { number }))

    // The operator may change SAP's tolerance at registration; left empty, SAP's applies.
    return {
      ...line,
      loadingNotePlannedKg: String(plannedKg),
      overDeliveryPercent: line.overDeliveryPercent || String(order.overDeliveryPercent),
      sapOverDeliveryPercent: String(order.overDeliveryPercent),
    }
  })
}

const PREREG_NUMBER = /^(JUL|BEL)-/

function readyTruck(truck: PreregTruck) {
  if (truck.status === 'CANCELLED')
    throw new CustomError(
      t('registration.truck_was_cancelled_in_pre_registration', { truckCode: truck.truckCode }),
      422,
    )

  if (truck.status === 'PENDING')
    throw new CustomError(
      truck.kind === 'JUL'
        ? t('registration.truck_has_no_confirmed_loading', { truckCode: truck.truckCode })
        : t('registration.truck_is_not_approved', { truckCode: truck.truckCode }),
      422,
    )

  return truck
}

/** A bare prereg number: one ready truck fills the form, several are offered to pick from. */
async function preregNumberLookup(number: string): Promise<RegistrationLookup> {
  const ready = (await preregService.find({ number })).filter((truck) => truck.status === 'READY')
  const held = await repository.heldCodes(ready.map((truck) => truck.truckCode))
  const open = ready.filter((truck) => !held.has(truck.truckCode))
  const [only] = open

  if (!open.length)
    throw ready.length
      ? new CustomError(t('registration.every_ready_truck', { number }), 409)
      : new NotFoundError(t('registration.no_ready_truck', { number }))

  if (only && open.length === 1) return preregPrefill(only)

  return {
    number,
    partnerName: open[0]?.partner.name ?? '',
    trucks: open.map((truck) => ({
      code: truck.truckCode,
      plateNumber: truck.plateNumber,
      driverName: truck.driverName,
      documents: truck.lines.map((line) =>
        [line.documentNumber, line.documentItem].filter(Boolean).join('/'),
      ),
      loadingDate: truck.loadingDate,
    })),
  }
}

export default {
  async list(query: RegistrationListFilter): Promise<RegistrationListResult> {
    const { items, total, groups } = await repository.list(query)

    const counts = Object.fromEntries([
      ['all', 0],
      ...registrationPhases.map((phase) => [phase, 0]),
    ]) as RegistrationCounts

    for (const group of groups) {
      counts.all += group._count._all
      counts[registrationPhaseOf(group.status, group.stageCode)] += group._count._all
    }

    return {
      items: items.map(present),
      total,
      counts,
    }
  },
  /** Registration out: the trip is completed and the RFID card is free for the next truck. */
  async checkOut(id: string, operatorId: string): Promise<RegistrationCheckedOut> {
    const row = await repository.checkOutSource(id)

    if (!row) throw new NotFoundError(t('common.registration_not_found'))

    if (row.status !== 'ACTIVE' || row.stageCode !== 'regist_out')
      throw new CustomError(
        t('registration.not_waiting_for_registration_out', {
          number: row.number,
          stage: row.stageCode,
          status: statusText(row.status),
        }),
        409,
      )

    if (!(await repository.checkOut(row.id, operatorId)))
      throw new CustomError(
        t('registration.was_checked_out_by_someone', { number: row.number }),
        409,
      )

    await journeyService.record({
      registrationId: row.id,
      event: 'CHECKED_OUT',
      source: 'CONSOLE',
      doneBy: operatorId,
    })

    return {
      id: row.id,
      number: row.number,
      weighingNumber: row.weighing?.number ?? null,
    }
  },
  async cardStatus(cardNumber: string): Promise<RegistrationCardStatus> {
    return {
      cardNumber,
      heldBy: await repository.holderOfCard(cardNumber),
    }
  },
  async settings(): Promise<RegistrationSettings> {
    return {
      queueTicket: env.REGISTRATION_QUEUE_TICKET,
      transactionTypes: await masterService.transactionRules(),
    }
  },
  /** The QC list of the DO's commodity with its SAP spec; a truck takes the list of its first DO. */
  async qualities(doNumber: string): Promise<DoQualityList> {
    const list = (await masterService.qualityLists([doNumber])).get(doNumber)

    if (!list) throw new NotFoundError(t('registration.do_is_not', { doNumber }))

    return list
  },
  /** Every loading note SAP has for the DO and has not deleted, open ones first. */
  async loadingNotes(doNumber: string): Promise<LoadingNoteList> {
    const contract = await masterService.contract(doNumber)

    if (!contract || contract.isClosed)
      throw new NotFoundError(t('registration.do_is_not_an_open', { doNumber }))

    const salesDocument = salesDocumentOf(contract)

    if (!salesDocument)
      throw new CustomError(t('registration.do_has_no_sap_sales_order', { doNumber }), 422)

    const [found, overDeliveryPercent] = await Promise.all([
      openLoadingNotes(salesDocument),
      sapOverDeliveryPercent(salesDocument),
    ])

    const holders = found.size
      ? await repository.loadingNoteHolders([...found.keys()])
      : new Map<string, never>()

    const notes = [...found].map(([number, row]): LoadingNoteOption => {
      const deliveredKg = sapKg(row.LLfimg)
      const heldBy = holders.get(number) ?? null

      return {
        number,
        plannedKg: sapKg(row.PlnLfimg),
        deliveredKg,
        isWeighed: deliveredKg > 0,
        heldBy,
        isAvailable: deliveredKg <= 0 && !heldBy,
      }
    })

    notes.sort(
      (a, b) => Number(b.isAvailable) - Number(a.isAvailable) || a.number.localeCompare(b.number),
    )

    return {
      doNumber: contract.doNumber,
      salesDocument,
      overDeliveryPercent,
      notes,
    }
  },
  /** Fills the form from a code the driver brings; a code already on a registration is refused. */
  async lookup(typed: string): Promise<RegistrationLookup> {
    if (PREREG_NUMBER.test(typed)) return preregNumberLookup(typed)

    const code = typed.startsWith('PR-')
      ? 'PR-' + typed.slice(3).replace(/O/g, '0').replace(/[IL]/g, '1')
      : typed

    if (code.startsWith('PR-') && !isPreregTruckCode(code))
      throw new CustomError(t('registration.is_not_a_pre_registration', { typed }), 422)

    const holder = await repository.holderOfCode(code)

    if (holder)
      throw new CustomError(
        t('registration.code_is_already_on_open', {
          code,
          number: holder.number,
          plateNumber: holder.plateNumber,
        }),
        409,
      )

    if (isPreregTruckCode(code)) {
      const [truck] = await preregService.find({ code })

      if (!truck) throw new NotFoundError(t('registration.no_pre_registration_truck', { code }))

      return preregPrefill(readyTruck(truck))
    }

    const ticket = await upstreamService.ticket(code)

    if (!ticket) throw new NotFoundError(t('registration.no_upstream_weighbridge_ticket', { code }))

    return upstreamPrefill(ticket)
  },
  async driverPhoto(registrationId: string) {
    const photo = await repository.photo(registrationId, 'DRIVER')

    if (!photo) throw new NotFoundError(t('registration.this_registration_has_no_driver'))

    return photo
  },
  async create(input: RegistrationCreateData, operatorId: string): Promise<RegistrationCreated> {
    const driverPhoto = decodePhoto(input.driverPhoto)
    const data = await withMasters(input)
    const placement = await placeInFlow(data.dos)

    for (let attempt = 1; ; attempt++) {
      try {
        const created = await repository.create(data, placement, driverPhoto, operatorId)

        await journeyService.record({
          registrationId: created.id,
          event: 'REGISTERED',
          source: 'CONSOLE',
          doneBy: operatorId,
          cardNumber: data.cardNumber,
          detail: {
            source: data.source,
            sourceCode: data.sourceCode || null,
            weighingType: data.weighingType,
            dos: data.dos.map((line) => ({
              doNumber: line.doNumber,
              poNumber: line.poNumber || null,
              transactionCode: line.transactionCode,
              loadingNoteNumber: line.loadingNoteNumber || null,
              loadingNotePlannedKg: line.loadingNotePlannedKg || null,
              overDeliveryPercent: line.overDeliveryPercent || null,
              sapOverDeliveryPercent: line.sapOverDeliveryPercent || null,
            })),
          },
        })

        return created
      } catch (error) {
        if (attempt >= 3 || !retryable(error)) throw error
      }
    }
  },
}
