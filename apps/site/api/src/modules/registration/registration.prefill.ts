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

/** The ticket's QC values by the plant's QC codes, without the ones the ticket leaves empty. */
function ticketQualities(ticket: UpstreamTicket) {
  const { ffa, moisture, dirt, dobi, broken } = ticket.qualities

  const values = {
    FFA: ffa,
    'M&I': moisture !== null && dirt !== null ? moisture + dirt : null,
    DOBI: dobi,
    BK: broken,
    WATER: moisture,
  }

  return Object.entries(values)
    .map(([code, value]) => ({
      code,
      estateValue: kgText(value),
    }))
    .filter((row) => row.estateValue)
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

  const qualities = ticketQualities(ticket)

  const qualityCodes = new Set((qualityLists.get(doNumber)?.items ?? []).map((item) => item.code))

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
    originTicket: {
      netBeforeDeductionKg: ticket.netBeforeDeductionKg,
      deductionKg: ticket.deductionKg,
      netKg: ticket.netKg,
      qualities,
    },
    values: {
      plateNumber: masters.vehicle?.plateNumber ?? '',
      // The sending plant's own code is kept, without a name, when the master lacks it.
      transporterCode: masters.transporter?.code ?? ticket.transporterCode,
      transporterName: masters.transporter?.name ?? '',
      licenseNumber: driver?.licenseNumber ?? '',
      driverName: driver?.name ?? '',
      sealNumber: ticket.sealNumber,
      hasOtherPartyWeight: hasWeights ? true : undefined,
      otherPartyReference: number,
      otherPartyWeighedAt: hasWeights ? (ticket.weighedAt?.toISOString() ?? '') : '',
      otherPartyGross: hasWeights ? gross : '',
      otherPartyTare: hasWeights ? tare : '',
      otherPartyDeduction: kgText(ticket.deductionKg),
      dos: line ? [line] : [],
      qualities: qualities.filter((row) => qualityCodes.has(row.code)),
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
    poNumber: contract.poNumber ?? '',
    poItem: contract.poItem ?? '',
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

const itemKey = (value: string | null) => value?.trim().replace(/^0+(?=\d)/, '') ?? ''

function matchPreregLine(
  line: PreregTruck['lines'][number],
  contracts: Awaited<ReturnType<typeof masterService.preregContracts>>,
) {
  const byDo = contracts.find((row) => row.doNumber === line.documentNumber)

  if (byDo)
    return {
      doNumber: byDo.doNumber,
      multiple: [] as string[],
    }

  const byPo = contracts.filter((row) => row.poNumber === line.documentNumber)

  if (byPo.length) {
    const wanted = itemKey(line.documentItem)
    const byItem = wanted ? byPo.filter((row) => itemKey(row.poItem) === wanted) : byPo
    const candidates = byItem.length ? byItem : wanted ? byPo.filter((row) => !row.poItem) : byPo

    if (candidates.length === 1)
      return {
        doNumber: candidates[0]?.doNumber ?? '',
        multiple: [] as string[],
      }

    if (candidates.length > 1)
      return {
        doNumber: '',
        multiple: candidates.map((row) => row.doNumber),
      }
  }

  const bySo = contracts.filter((row) => row.soNumber === line.documentNumber)

  if (bySo.length === 1)
    return {
      doNumber: bySo[0]?.doNumber ?? '',
      multiple: [] as string[],
    }

  if (bySo.length > 1)
    return {
      doNumber: '',
      multiple: bySo.map((row) => row.doNumber),
    }

  const byContract = contracts.filter((row) => row.contractNumber === line.documentNumber)

  if (byContract.length === 1)
    return {
      doNumber: byContract[0]?.doNumber ?? '',
      multiple: [] as string[],
    }

  return {
    doNumber: '',
    multiple: byContract.length > 1 ? byContract.map((row) => row.doNumber) : ([] as string[]),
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

  const matches = truck.lines.map((line) => matchPreregLine(line, contracts))

  const masters = await masterService.forRegistration({
    plateNumber: truck.plateNumber ?? '',
    licenseNumber: truck.driverLicenseNumber,
    transporterCode: null,
    tankerNumber: null,
    doNumbers: [...new Set(matches.map((match) => match.doNumber).filter(Boolean))],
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
    const match = matches[index]

    const contract = match?.doNumber
      ? masters.contracts.find((row) => row.doNumber === match.doNumber)
      : undefined

    if (contract)
      return [
        doLine(contract, names, {
          factoryNet: '',
          loadingNoteNumber: line.loadingNoteNumber ?? '',
        }),
      ]

    if (match?.multiple.length) {
      missingDos.push(
        line.documentItem
          ? `PO ${line.documentNumber} item ${line.documentItem} matches ${match.multiple.join(', ')}; pick the right PO/DO.`
          : `DO ${line.documentNumber} matches ${match.multiple.join(', ')}; pick the right PO/DO.`,
      )

      return []
    }

    missingDos.push(
      line.documentItem
        ? `PO ${line.documentNumber} item ${line.documentItem} has no open PO/DO in the register here; add the PO/DO by hand.`
        : `DO ${line.documentNumber} is not open in the PO/DO register here; add the PO/DO by hand.`,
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
    originTicket: null,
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
      otherPartyDeduction: '',
      dos,
      qualities: [],
    },
  }
}
