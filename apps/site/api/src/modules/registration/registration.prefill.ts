import type { RegistrationDoInput, RegistrationPrefill } from '@awb/contracts'
import { CustomError } from '@awb/server-core'
import { env } from '../../config/env'
import masterService from '../master/master.service'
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
 * the save checks pass on what is shown; anything the operator must pick is listed in notes.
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

  const notes: string[] = []
  const contract = masters.contracts[0]
  const { names } = masters

  if (!masters.vehicle)
    notes.push(
      ticket.plateNumber
        ? `Truck ${ticket.plateNumber} on the ticket is not in the truck master; pick the truck.`
        : 'The ticket has no truck plate; pick the truck.',
    )

  const ticketLicense = ticket.driverLicenses.at(-1)

  if (driver)
    notes.push(
      `Driver ${driver.name} (licence ${driver.licenseNumber}) was found from the ticket; check the driver.`,
    )
  else if (ticketLicense)
    notes.push(
      `Driver licence ${ticketLicense} on the ticket is not in the driver master; pick the driver.`,
    )
  else if (ticket.driverName)
    notes.push(`The ticket names driver ${ticket.driverName}; pick the driver licence.`)
  else notes.push('Pick the driver licence.')

  if (ticket.transporterCode && !masters.transporter)
    notes.push(`Transporter ${ticket.transporterCode} is not in the master; pick the transporter.`)

  if (!contract)
    notes.push(
      contracts.length > 1
        ? `DOs ${contracts.map((row) => row.doNumber).join(', ')} all match ${documents}; add the right one.`
        : documents
          ? `No open DO in the register matches ${documents}; add the DO by hand.`
          : 'The ticket has no SO or STO; add the DO by hand.',
    )

  const gross = kgText(ticket.grossKg)
  const tare = kgText(ticket.tareKg)
  const hasWeights = !!gross && !!tare && !!ticket.weighedAt && Number(tare) < Number(gross)

  if (!hasWeights)
    notes.push('The ticket weights are incomplete; enter the other-party ticket by hand.')

  const line: RegistrationDoInput | undefined = contract && {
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
    factoryNet: kgText(ticket.netKg),
    loadingNoteNumber: '',
    overDeliveryPercent: '',
    deductionKg: '',
    deductionPercent: '',
  }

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
    notes,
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
