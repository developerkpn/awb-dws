import type { PreregTruck, RegistrationDoInput, RegistrationPrefill } from '@awb/contracts'
import { CustomError } from '@awb/server-core'
import { env } from '../../config/env'
import { PLANT_UTC_OFFSET_MS } from '../../lib/plant-time'
import masterService from '../master/master.service'
import type { RegistrationMasters } from '../../types/master'
import type { UpstreamTicket } from '../../types/upstream'

const kgText = (value: number | null) =>
  value !== null && value > 0 ? String(Math.round(value * 1000) / 1000) : ''

export const sitePlants = () =>
  env.SITE_SAP_PLANTS.split(',')
    .map((plant) => plant.trim())
    .filter(Boolean)

/** Ticket QC values by the plant's QC codes, filled only when the DO's QC list has the code. */
function ticketQualities(ticket: UpstreamTicket, codes: string[]) {
  const { ffa, moisture, dirt, dobi, broken } = ticket.qualities

  const values: Record<string, number | null> = {
    FFA: ffa,
    DOBI: dobi,
    BK: broken,
    WATER: moisture,
    'M&I': moisture !== null && dirt !== null ? moisture + dirt : null,
  }

  return codes.flatMap((code) => {
    const estateValue = kgText(values[code] ?? null)

    return estateValue
      ? [
          {
            code,
            estateValue,
          },
        ]
      : []
  })
}

/**
 * Turns a dispatch ticket of an upstream plant into form values. Only master rows are filled, so
 * the save checks pass on what is shown; what the operator must pick gets a note on its input.
 */
export async function upstreamPrefill(ticket: UpstreamTicket): Promise<RegistrationPrefill> {
  const number = ticket.ticketNumber

  if (!ticket.isDispatch)
    throw new CustomError(
      `Ticket ${number} is not a dispatch of plant ${ticket.fromPlant}; scan the ticket the truck left with`,
      422,
    )

  if (ticket.toPlant && !sitePlants().includes(ticket.toPlant))
    throw new CustomError(`Ticket ${number} is for plant ${ticket.toPlant}, not this plant`, 422)

  const documents = [ticket.salesOrder, ticket.stoNumber].filter(Boolean).join(' / ')

  const [contracts, drivers] = await Promise.all([
    masterService.upstreamContracts(ticket.salesOrder, ticket.stoNumber),
    masterService.upstreamDrivers(ticket.driverLicenses, ticket.driverName),
  ])

  const doNumber = contracts.length === 1 ? (contracts[0]?.doNumber ?? '') : ''
  const driver = drivers.length === 1 ? drivers[0] : undefined

  const [masters, qualityLists] = await Promise.all([
    masterService.forRegistration({
      plateNumber: ticket.plateNumber,
      licenseNumber: null,
      transporterCode: ticket.transporterCode || null,
      tankerNumber: null,
      destinationCode: null,
      doNumbers: doNumber ? [doNumber] : [],
    }),
    masterService.qualityLists(doNumber ? [doNumber] : []),
  ])

  const fieldNotes: RegistrationPrefill['fieldNotes'] = {}
  const contract = masters.contracts[0]
  const { names } = masters

  if (!masters.vehicle)
    fieldNotes.plateNumber = ticket.plateNumber
      ? `Truck ${ticket.plateNumber} on the ticket is not in the truck master; pick the truck.`
      : 'The ticket has no truck plate; pick the truck.'

  const ticketLicense = ticket.driverLicenses.at(-1)

  if (!driver)
    fieldNotes.licenseNumber = ticketLicense
      ? `Driver licence ${ticketLicense} on the ticket is not in the driver master; pick the driver.`
      : ticket.driverName
        ? `The ticket names driver ${ticket.driverName}; pick the driver licence.`
        : 'The ticket has no driver; pick the driver licence.'

  if (ticket.transporterCode && !masters.transporter)
    fieldNotes.transporterCode = `Transporter ${ticket.transporterCode} is not in the master; pick the transporter.`

  if (!contract)
    fieldNotes.dos =
      contracts.length > 1
        ? `DOs ${contracts.map((row) => row.doNumber).join(', ')} all match ${documents}; add the right one.`
        : documents
          ? `No open DO in the register matches ${documents}; add the DO by hand.`
          : 'The ticket has no SO or STO; add the DO by hand.'

  const gross = kgText(ticket.grossKg)
  const tare = kgText(ticket.tareKg)
  const hasWeights = !!gross && !!tare && !!ticket.weighedAt && Number(tare) < Number(gross)

  if (!hasWeights)
    fieldNotes.hasOtherPartyWeight =
      'The ticket weights are incomplete; enter the other-party ticket by hand.'

  const line =
    contract &&
    doLine(contract, names, {
      factoryNet: kgText(ticket.netKg),
      loadingNoteNumber: '',
    })

  const qualityCodes = (qualityLists.get(doNumber)?.items ?? []).map((item) => item.code)

  return {
    source: 'UPSTREAM',
    code: number,
    title: [
      `Upstream ticket ${number} from plant ${ticket.fromPlant}`,
      ticket.estate && `estate ${ticket.estate}`,
    ]
      .filter(Boolean)
      .join(', '),
    fieldNotes,
    notes: [],
    values: {
      plateNumber: masters.vehicle?.plateNumber ?? '',
      transporterCode: masters.transporter?.code ?? '',
      transporterName: masters.transporter?.name ?? '',
      licenseNumber: driver?.licenseNumber ?? '',
      driverName: driver?.name ?? '',
      sealNumber: ticket.sealNumber,
      hasOtherPartyWeight: hasWeights ? true : undefined,
      otherPartyReference: number,
      otherPartyWeighedAt: hasWeights ? (ticket.weighedAt?.toISOString() ?? '') : '',
      otherPartyGross: hasWeights ? gross : '',
      otherPartyTare: hasWeights ? tare : '',
      dos: line ? [line] : [],
      qualities: ticketQualities(ticket, qualityCodes),
    },
  }
}

function doLine(
  contract: RegistrationMasters['contracts'][number],
  names: RegistrationMasters['names'],
  extra: Pick<RegistrationDoInput, 'factoryNet' | 'loadingNoteNumber'>,
): RegistrationDoInput {
  return {
    transactionCode: contract.transactionCode,
    transactionName: names.transactionType.get(contract.transactionCode) ?? '',
    doNumber: contract.doNumber,
    piNumber: contract.piNumber ?? '',
    commodityCode: contract.commodityCode ?? '',
    commodityName: (contract.commodityCode && names.commodity.get(contract.commodityCode)) || '',
    contractNumber: contract.contractNumber ?? '',
    relationCode: contract.relationCode ?? '',
    relationName: (contract.relationCode && names.relation.get(contract.relationCode)) || '',
    transporterCode: contract.transporterCode ?? '',
    estate:
      (contract.estateCode && names.estate.get(contract.estateCode)) || contract.estateCode || '',
    overDeliveryPercent: '',
    deductionKg: '',
    deductionPercent: '',
    ...extra,
  }
}

/**
 * Turns a ready prereg truck into form values: its DOs in the order the customer entered them,
 * with the loading note from SAP. Only master rows are filled; the rest gets a note on its input.
 */
export async function preregPrefill(truck: PreregTruck): Promise<RegistrationPrefill> {
  const contracts = await masterService.preregContracts([
    ...new Set(truck.lines.map((line) => line.documentNumber)),
  ])

  const picks = truck.lines.map((line) => {
    const byContract = contracts.filter((row) => row.contractNumber === line.documentNumber)

    return (
      contracts.find((row) => row.doNumber === line.documentNumber)?.doNumber ??
      (byContract.length === 1 ? (byContract[0]?.doNumber ?? '') : '')
    )
  })

  const masters = await masterService.forRegistration({
    plateNumber: truck.plateNumber ?? '',
    licenseNumber: truck.driverLicenseNumber,
    transporterCode: null,
    tankerNumber: null,
    destinationCode: null,
    doNumbers: [...new Set(picks.filter(Boolean))],
  })

  const fieldNotes: RegistrationPrefill['fieldNotes'] = {}
  const notes: string[] = []
  const missingDos: string[] = []
  const { vehicle, driver, names } = masters

  if (!vehicle)
    fieldNotes.plateNumber = truck.plateNumber
      ? `Truck ${truck.plateNumber} from pre-registration is not in the truck master; pick the truck.`
      : 'Pre-registration has no truck plate; pick the truck.'

  if (!driver)
    fieldNotes.licenseNumber = truck.driverLicenseNumber
      ? `Driver licence ${truck.driverLicenseNumber} from pre-registration is not in the driver master; pick the driver.`
      : 'Pre-registration has no driver licence; pick the driver.'

  const dos = truck.lines.flatMap((line, index) => {
    const contract = masters.contracts.find((row) => row.doNumber === picks[index])

    if (contract)
      return [
        doLine(contract, names, {
          factoryNet: '',
          loadingNoteNumber: line.loadingNoteNumber ?? '',
        }),
      ]

    missingDos.push(
      line.documentItem
        ? `PO ${line.documentNumber} item ${line.documentItem} has no open DO in the register here; add the DO by hand.`
        : `DO ${line.documentNumber} is not open in the DO register here; add the DO by hand.`,
    )

    return []
  })

  if (missingDos.length) fieldNotes.dos = missingDos.join(' ')

  const today = new Date(Date.now() + PLANT_UTC_OFFSET_MS).toISOString().slice(0, 10)

  if (truck.loadingDate && truck.loadingDate !== today)
    notes.push(
      `The planned loading date is ${truck.loadingDate}; check the truck is expected today.`,
    )

  return {
    source: 'PREREG',
    code: truck.truckCode,
    title: [
      `${truck.kind} pre-registration truck ${truck.truckCode} for ${truck.partner.name}`,
      truck.lines.length > 1 && `${truck.lines.length} DOs`,
    ]
      .filter(Boolean)
      .join(', '),
    fieldNotes,
    notes,
    values: {
      plateNumber: vehicle?.plateNumber ?? '',
      transporterCode: vehicle?.transporterCode ?? '',
      transporterName: vehicle?.transporterName ?? '',
      licenseNumber: driver?.licenseNumber ?? '',
      driverName: driver?.name ?? '',
      sealNumber: '',
      hasOtherPartyWeight: undefined,
      otherPartyReference: '',
      otherPartyWeighedAt: '',
      otherPartyGross: '',
      otherPartyTare: '',
      dos,
      qualities: [],
    },
  }
}
