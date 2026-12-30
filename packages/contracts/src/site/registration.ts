import { t } from '@awb/i18n'
import { z } from 'zod'
import { sortDirection } from '../common/sorting'

/** Gate registration at the plant, with every input of the WB.NET "Registrasi Masuk" form. */
export const weighingTypes = ['2X', 'NX', 'NON'] as const
export const weighingType = z.enum(weighingTypes)
export type WeighingType = z.infer<typeof weighingType>

/** The truck moves through the stages of its plant flow; the status says how it is doing there. */
export const registrationStatuses = [
  'ACTIVE',
  'ON_HOLD',
  'REJECTED',
  'COMPLETED',
  'CANCELLED',
] as const
export const registrationStatus = z.enum(registrationStatuses)
export type RegistrationStatus = z.infer<typeof registrationStatus>

/** Stage codes of the plant flows, the same codes as VCF, in the order a truck meets them. */
export const flowStageCodes = [
  'regist_in',
  'wb_in',
  'inspection',
  'loading',
  'sampling',
  'lab',
  'unloading',
  'wb_out',
  'regist_out',
] as const
export type FlowStageCode = (typeof flowStageCodes)[number]

/** List tabs: open registrations by where the truck is, finished ones by status. */
export const registrationPhases = [
  'WB_IN',
  'PROCESS',
  'WB_OUT',
  'REGIST_OUT',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
] as const
export const registrationPhase = z.enum(registrationPhases)
export type RegistrationPhase = z.infer<typeof registrationPhase>

/** Still on site and holding its card. A rejected truck still on site stays ACTIVE; REJECTED means it has ended. */
export const openRegistrationStatuses = ['ACTIVE', 'ON_HOLD'] as const

/** Ended registrations, listed by status rather than by stage. */
export const endedRegistrationStatuses = ['COMPLETED', 'REJECTED', 'CANCELLED'] as const

type EndedStatus = (typeof endedRegistrationStatuses)[number]

export const isEndedRegistrationStatus = (status: string): status is EndedStatus =>
  (endedRegistrationStatuses as readonly string[]).includes(status)

export const registrationPhaseStages = {
  WB_IN: ['regist_in', 'wb_in'],
  PROCESS: ['inspection', 'loading', 'sampling', 'lab', 'unloading'],
  WB_OUT: ['wb_out'],
  REGIST_OUT: ['regist_out'],
} as const satisfies Partial<Record<RegistrationPhase, readonly FlowStageCode[]>>

export function registrationPhaseOf(status: string, stageCode: string): RegistrationPhase {
  if (isEndedRegistrationStatus(status)) return status

  const phase = (
    Object.keys(registrationPhaseStages) as (keyof typeof registrationPhaseStages)[]
  ).find((key) => (registrationPhaseStages[key] as readonly string[]).includes(stageCode))

  return phase ?? 'PROCESS'
}

/** Whether the registration form asks for the queue ticket the truck got at the buffer parking; set per plant. */
export const queueTicketModes = ['off', 'optional', 'required'] as const
export const queueTicketMode = z.enum(queueTicketModes)
export type QueueTicketMode = z.infer<typeof queueTicketMode>

/** Internal plant rule of a transaction type (loading note and tanker requirements). */
export interface TransactionTypeRule {
  code: string
  name: string
  requiresLoadingNote: boolean
  requiresTanker: boolean
}

/** Plant settings the registration form follows. */
export interface RegistrationSettings {
  queueTicket: QueueTicketMode
  transactionTypes: TransactionTypeRule[]
}

const text = (max: number) => z.string().trim().max(max).default('')
const code = (max: number) => z.string().trim().toUpperCase().max(max).default('')

const requiredCode = (max: number, message: () => string) =>
  z.string().trim().toUpperCase().min(1, { error: message }).max(max)

/** Photos come from the camera only, as a JPEG of at most 960 px, well under this limit. */
export const registrationPhotoMaxLength = 1_500_000
export const registrationPhotoPattern = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/

const decimal = z
  .string()
  .trim()
  .regex(/^(\d{1,12}(\.\d{1,3})?)?$/, {
    error: () => t('validation.enter_a_number_up'),
  })
  .default('')

/** QC values are short numbers in WB.NET (at most 10 characters). */
const qcValue = z
  .string()
  .trim()
  .regex(/^(\d{1,6}(\.\d{1,3})?)?$/, {
    error: () => t('validation.enter_a_number_up'),
  })
  .default('')

/** The estate's value for one QC item of the truck. The mill value is typed at weigh-out. */
export const registrationQualityInput = z.object({
  code: requiredCode(20, () => t('validation.enter_the_qc_code')),
  estateValue: qcValue,
})

export const registrationDoInput = z
  .object({
    transactionCode: requiredCode(10, () => t('validation.choose_the_transaction_type')),
    transactionName: text(100),
    doNumber: requiredCode(50, () => t('validation.choose_a_po_do_number')),
    poNumber: code(20),
    poItem: text(10),
    piNumber: text(50),
    commodityCode: text(30),
    commodityName: text(100),
    contractNumber: text(50),
    relationCode: code(20),
    relationName: text(150),
    transporterCode: code(20),
    estate: text(100),
    factoryNet: decimal,
    loadingNoteNumber: text(20),
    // JUL only: over-delivery tolerance in %, filled from SAP and changeable; empty takes SAP's.
    overDeliveryPercent: decimal,
    // One deduction amount per DO, in kg or in % of gross less tare; WB.NET keeps no deduction codes.
    deductionKg: decimal,
    deductionPercent: decimal,
  })
  .superRefine((value, ctx) => {
    if (value.deductionKg && value.deductionPercent) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.enter_the_deduction_in_kg'),
        path: ['deductionPercent'],
      })
    } else if (Number(value.deductionPercent || 0) > 100) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.the_deduction_cannot_be_more'),
        path: ['deductionPercent'],
      })
    }

    if (Number(value.overDeliveryPercent || 0) > 100) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.the_tolerance_cannot_be_more'),
        path: ['overDeliveryPercent'],
      })
    }

    // A sale cannot be registered without its SAP loading note.
    if (value.transactionCode.toUpperCase() === 'JUL' && !value.loadingNoteNumber) {
      ctx.addIssue({
        code: 'custom',
        message: t('common.enter_the_loading_note'),
        path: ['loadingNoteNumber'],
      })
    }
  })

/** Where the form was filled from: typed by hand, an upstream weighbridge ticket, or a prereg truck QR. */
export const registrationSources = ['MANUAL', 'UPSTREAM', 'PREREG'] as const
export const registrationSource = z.enum(registrationSources)
export type RegistrationSource = z.infer<typeof registrationSource>

export const registrationCreateInput = z
  .object({
    source: registrationSource.default('MANUAL'),
    // The scanned or typed code; one code fills one registration that is not cancelled.
    sourceCode: code(40),
    cardNumber: code(30),
    queueTicketNumber: code(30),
    driverPhoto: z
      .string()
      .max(registrationPhotoMaxLength, {
        error: () => t('validation.the_photo_is_too_large'),
      })
      .default(''),
    weighingType: weighingType.default('2X'),
    plateNumber: code(20),
    transporterCode: code(20),
    transporterName: text(150),
    licenseNumber: text(30),
    driverName: text(150),
    tankerNumber: code(30),
    passengerCount: z.coerce.number().int().min(0).max(99).default(0),
    passengerNames: text(500),
    needsLastWeighingCheck: z.boolean().default(false),
    // At most one container per truck, as in WB.NET's data.
    deliveryNote: text(50),
    isDifferentEstate: z.boolean().default(false),
    isReturn: z.boolean().default(false),
    sealNumber: text(100),
    ticketRemark: text(250),
    reportRemark: text(250),
    additionalInfo: text(250),
    containerNumber: code(30),
    containerSealNumber: text(50),
    needsContainerCheck: z.boolean().default(false),
    hasOtherPartyWeight: z.boolean().default(false),
    otherPartyReference: text(50),
    otherPartyWeighedAt: z.union([z.iso.datetime({ offset: true }), z.literal('')]).default(''),
    otherPartyGross: decimal,
    otherPartyTare: decimal,
    // The deduction in kg on the origin ticket, if any: from staging, or typed for another party.
    otherPartyDeduction: decimal,
    dos: z.array(registrationDoInput).max(50).default([]),
    // One QC set per truck, from the first DO's QC list, as WB.NET's Quality Control tab.
    qualities: z.array(registrationQualityInput).max(30).default([]),
  })
  .superRefine((value, ctx) => {
    if (value.source !== 'MANUAL' && !value.sourceCode) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.scan_or_type_the_code'),
        path: ['sourceCode'],
      })
    }

    // WB.NET's checks on Simpan, in its order, plus the plant console's photo and card.
    if (!value.plateNumber) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.enter_the_truck_plate'),
        path: ['plateNumber'],
      })
    }

    if (!value.licenseNumber) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.pick_the_driver'),
        path: ['licenseNumber'],
      })
    }

    if (!value.dos.length) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.add_at_least_one_po'),
        path: ['dos'],
      })
    }

    // One truck follows one flow, and the flow comes from the transaction type.
    if (new Set(value.dos.map((line) => line.transactionCode).filter(Boolean)).size > 1) {
      ctx.addIssue({
        code: 'custom',
        message: t('common.all_po_do_entries'),
        path: ['dos'],
      })
    }

    for (const [index, line] of value.dos.entries()) {
      if (value.dos.slice(0, index).some((other) => other.doNumber === line.doNumber)) {
        ctx.addIssue({
          code: 'custom',
          message: t('validation.this_po_do_is_already'),
          path: ['dos', index, 'doNumber'],
        })
      }
    }

    if (value.containerSealNumber && !value.containerNumber) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.enter_the_container_number'),
        path: ['containerNumber'],
      })
    }

    if (!value.driverPhoto) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.take_a_photo'),
        path: ['driverPhoto'],
      })
    } else if (!registrationPhotoPattern.test(value.driverPhoto)) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.take_the_driver_photo'),
        path: ['driverPhoto'],
      })
    }

    // The driver taps this card at every stage, so no truck may enter without one.
    if (!value.cardNumber) {
      ctx.addIssue({
        code: 'custom',
        message: t('validation.tap_the_rfid_card'),
        path: ['cardNumber'],
      })
    }

    // A ticket counts only with all of it: reference, when it was weighed, gross and tare.
    if (value.hasOtherPartyWeight) {
      const gross = Number(value.otherPartyGross || 0)

      const missing = [
        ['otherPartyReference', t('common.enter_the_ticket_number')],
        ['otherPartyWeighedAt', t('validation.enter_when_the_other_party')],
        ['otherPartyTare', t('validation.enter_the_tare_weight')],
      ] as const

      for (const [field, message] of missing) {
        if (!value[field])
          ctx.addIssue({
            code: 'custom',
            message,
            path: [field],
          })
      }

      if (gross <= 0) {
        ctx.addIssue({
          code: 'custom',
          message: t('validation.enter_the_gross_weight'),
          path: ['otherPartyGross'],
        })
      } else if (value.otherPartyTare && Number(value.otherPartyTare) >= gross) {
        ctx.addIssue({
          code: 'custom',
          message: t('validation.tare_must_be_less_than'),
          path: ['otherPartyTare'],
        })
      } else if (
        Number(value.otherPartyDeduction || 0) > 0 &&
        Number(value.otherPartyDeduction) >= gross - Number(value.otherPartyTare || 0)
      ) {
        ctx.addIssue({
          code: 'custom',
          message: t('validation.deduction_must_be_less_than'),
          path: ['otherPartyDeduction'],
        })
      }
    }
  })

export type RegistrationCreateInput = z.input<typeof registrationCreateInput>
export type RegistrationCreateData = z.output<typeof registrationCreateInput>
export type RegistrationDoInput = z.input<typeof registrationDoInput>
export type RegistrationQualityInput = z.input<typeof registrationQualityInput>

export const registrationSortFields = [
  'registeredAt',
  'number',
  'plateNumber',
  'driverName',
  'status',
] as const
export type RegistrationSortField = (typeof registrationSortFields)[number]

export const registrationListQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  phase: registrationPhase.optional(),
  sortBy: z.enum(registrationSortFields).default('registeredAt'),
  sortDirection: sortDirection.default('desc'),
})
export type RegistrationListQuery = z.input<typeof registrationListQuery>

export const registrationCardNumber = requiredCode(30, () => t('validation.enter_the_card_number'))

/** A code the driver brings: scanning its QR types the same text. */
export const registrationLookupQuery = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(3, {
      error: () => t('validation.scan_or_type_the_code_2'),
    })
    .max(40, {
      error: () => t('validation.the_code_is_too_long'),
    }),
})
export type RegistrationLookupQuery = z.input<typeof registrationLookupQuery>

/** What a code fills in on the form; the operator checks it and every save check still runs. */
/** The inputs a code can leave empty, each with the reason shown under it. */
export type RegistrationPrefillField =
  'plateNumber' | 'licenseNumber' | 'dos' | 'hasOtherPartyWeight'

/** Ticket figures the form shows but the operator cannot type; null when the ticket has none. */
export interface OriginTicketFigures {
  netBeforeDeductionKg: number | null
  deductionKg: number | null
  /** Net after deduction; the mill net of the PO/DO when the truck carries one. */
  netKg: number | null
  /** Every QC value on the ticket, also before a DO says which items the plant wants. */
  qualities: RegistrationQualityInput[]
}

export interface RegistrationPrefill {
  source: Exclude<RegistrationSource, 'MANUAL'>
  code: string
  /** Where the data came from, e.g. the upstream plant and ticket. */
  title: string
  /** Why an input the code could not fill is empty, in plain sentences. */
  fieldNotes: Partial<Record<RegistrationPrefillField, string>>
  /** What is not about one input, e.g. a planned loading date that is not today. */
  notes: string[]
  /** Null for a prereg truck, which brings no staging ticket. */
  originTicket: OriginTicketFigures | null
  values: {
    plateNumber: string
    transporterCode: string
    transporterName: string
    licenseNumber: string
    driverName: string
    sealNumber: string
    hasOtherPartyWeight: boolean | undefined
    otherPartyReference: string
    otherPartyWeighedAt: string
    otherPartyGross: string
    otherPartyTare: string
    otherPartyDeduction: string
    dos: RegistrationDoInput[]
    qualities: RegistrationQualityInput[]
  }
}

/** A ready prereg truck not yet on a registration here, offered when a bare prereg number is typed. */
export interface RegistrationTruckChoice {
  code: string
  plateNumber: string | null
  driverName: string | null
  documents: string[]
  loadingDate: string | null
}

export interface RegistrationTruckChoices {
  number: string
  partnerName: string
  trucks: RegistrationTruckChoice[]
}

/** A code fills the form; a prereg number with several ready trucks asks which one. */
export type RegistrationLookup = RegistrationPrefill | RegistrationTruckChoices

export const loadingNoteListQuery = z.object({
  doNumber: requiredCode(100, () => t('validation.enter_the_do_number')),
})
export type LoadingNoteListQuery = z.input<typeof loadingNoteListQuery>

/** One SAP loading note of a DO. It is taken once SAP has weighed it or a registration that is not cancelled carries it. */
export interface LoadingNoteOption {
  number: string
  plannedKg: number
  deliveredKg: number
  isWeighed: boolean
  heldBy: {
    id: string
    number: string
    plateNumber: string
  } | null
  isAvailable: boolean
}

/** The loading notes SAP has for the sales order of a DO, open ones first. */
export interface LoadingNoteList {
  doNumber: string
  salesDocument: string
  /** SAP's over-delivery tolerance of the sales order in % (`UebtoInv`), the default at registration. */
  overDeliveryPercent: number
  notes: LoadingNoteOption[]
}

export const doQualityListQuery = z.object({
  doNumber: requiredCode(100, () => t('validation.enter_the_do_number')),
})
export type DoQualityListQuery = z.input<typeof doQualityListQuery>

/** One row of the QC tab: an item on the commodity's QC list, with the DO's SAP spec for it. */
export interface DoQualityItem {
  code: string
  name: string
  sapSpecification: string | null
  isNetDeduction: boolean
}

/** The QC rows of a DO's commodity. A truck gets the list of its first DO. */
export interface DoQualityList {
  doNumber: string
  commodityCode: string | null
  items: DoQualityItem[]
}

/** Whether a card is still held by a registration that has not finished. */
export interface RegistrationCardStatus {
  cardNumber: string
  heldBy: {
    id: string
    number: string
    plateNumber: string
  } | null
}

export interface RegistrationListItem {
  id: string
  number: string
  cardNumber: string | null
  queueTicketNumber: string | null
  registeredAt: string
  referenceNumber: string | null
  checkedOutBy: string | null
  checkedOutAt: string | null
  plateNumber: string
  tankerNumber: string | null
  licenseNumber: string | null
  driverName: string | null
  transporterCode: string | null
  transporterName: string | null
  weighingType: WeighingType
  otherPartyNet: string | null
  deliveryNote: string | null
  sealNumber: string | null
  ticketRemark: string | null
  createdBy: string | null
  createdAt: string
  revisedBy: string | null
  revisedAt: string | null
  cancelledBy: string | null
  cancelledAt: string | null
  status: RegistrationStatus
  hasDriverPhoto: boolean
  /** Weighed out, so its ticket can be shown. */
  hasTicket: boolean
  flow: RegistrationFlow
  stage: RegistrationStage
  dos: RegistrationListDo[]
  destinationCode: string | null
}

export interface RegistrationFlow {
  code: string
  name: string
}

export interface RegistrationStage {
  code: string
  name: string
  step: number
  steps: number
}

export interface RegistrationListDo {
  doNumber: string
  poNumber: string | null
  poItem: string | null
  transactionCode: string
  commodityCode: string | null
  commodityName: string | null
  relationName: string | null
}

export type RegistrationCounts = Record<RegistrationPhase, number> & { all: number }

export interface RegistrationListResult {
  items: RegistrationListItem[]
  total: number
  counts: RegistrationCounts
}

export interface RegistrationCreated {
  id: string
  number: string
}

/** Registration out: the trip is completed and the RFID card is free; the weighing ticket follows. */
export interface RegistrationCheckedOut {
  id: string
  number: string
  weighingNumber: string | null
}
