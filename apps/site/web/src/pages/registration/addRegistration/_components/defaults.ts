import { t } from '@awb/i18n'
import type { RegistrationCreateInput, RegistrationDoInput } from '@awb/contracts'

export function emptyRegistration(): RegistrationCreateInput {
  return {
    source: 'MANUAL',
    sourceCode: '',
    cardNumber: '',
    queueTicketNumber: '',
    driverPhoto: '',
    weighingType: '2X',
    plateNumber: '',
    transporterCode: '',
    transporterName: '',
    licenseNumber: '',
    driverName: '',
    tankerNumber: '',
    passengerCount: 0,
    passengerNames: '',
    needsLastWeighingCheck: false,
    deliveryNote: '',
    isDifferentEstate: false,
    isReturn: false,
    sealNumber: '',
    ticketRemark: '',
    reportRemark: '',
    additionalInfo: '',
    containerNumber: '',
    containerSealNumber: '',
    needsContainerCheck: false,
    // Left unanswered on purpose: the operator must say whether there is an origin WB ticket.
    hasOtherPartyWeight: undefined,
    otherPartyReference: '',
    otherPartyWeighedAt: '',
    otherPartyGross: '',
    otherPartyTare: '',
    otherPartyDeduction: '',
    dos: [],
    qualities: [],
  }
}

export function emptyDo(): RegistrationDoInput {
  return {
    transactionCode: '',
    transactionName: '',
    doNumber: '',
    poNumber: '',
    poItem: '',
    piNumber: '',
    commodityCode: '',
    commodityName: '',
    contractNumber: '',
    relationCode: '',
    relationName: '',
    transporterCode: '',
    estate: '',
    factoryNet: '',
    loadingNoteNumber: '',
    overDeliveryPercent: '',
    deductionKg: '',
    deductionPercent: '',
  }
}

// NX is shown as 4X; a registration without weighing (NON) is no longer offered.
export const WEIGHING_TYPE_OPTIONS = [
  {
    value: '2X',
    label: '2X',
    description: t('registration.weighed_in_and_out'),
  },
  {
    value: 'NX',
    label: '4X',
    description: t('registration.weighed_four_times'),
  },
] as const

export function formatKg(value: number) {
  return value.toLocaleString('en-US', { maximumFractionDigits: 3 })
}

export function sumDecimal(values: (string | undefined)[]) {
  return values.reduce((sum, value) => sum + (Number(value) || 0), 0)
}
