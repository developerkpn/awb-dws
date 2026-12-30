import type { TicketData, TicketPadSide } from '../../types/weighing'
import { plantClock } from '../../lib/plant-time'

/**
 * The weighing ticket as plain text for the DM-76H printer on its "Generic / Text Only" driver, which keeps
 * characters but not positions; 33 characters fit on a line of the 76 mm roll.
 */
const WIDTH = 33
const LABEL = 11
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function pad(text: string, width: number, side: TicketPadSide = 'right') {
  const cut = text.slice(0, width)
  const room = width - cut.length

  if (side === 'left') return ' '.repeat(room) + cut

  if (side === 'both') {
    const before = Math.floor(room / 2)

    return ' '.repeat(before) + cut + ' '.repeat(room - before)
  }

  return cut + ' '.repeat(room)
}

/** Word wrap; a word longer than the line breaks after its last / or - that fits, else it is cut. */
function wrap(text: string, width: number) {
  const lines: string[] = []
  let line = ''

  for (let word of text.split(/\s+/).filter(Boolean)) {
    while (word.length > width) {
      if (line) lines.push(line)

      const breakAt = Math.max(word.lastIndexOf('/', width - 1), word.lastIndexOf('-', width - 1))
      const cut = breakAt > 0 ? breakAt + 1 : width

      lines.push(word.slice(0, cut))
      word = word.slice(cut)
      line = ''
    }

    if (!word) continue

    if (!line) line = word
    else if (line.length + 1 + word.length <= width) line += ` ${word}`
    else {
      lines.push(line)
      line = word
    }
  }

  if (line) lines.push(line)

  return lines
}

/** 37370 as "37,370"; a fraction keeps two decimals. */
function kg(value: string | number | null | undefined) {
  const number = Number(value ?? 0) || 0
  const decimals = Number.isInteger(number) ? 0 : 2

  return number.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

const two = (value: number) => String(value).padStart(2, '0')

const hms = (wall: Date) =>
  `${two(wall.getUTCHours())}:${two(wall.getUTCMinutes())}:${two(wall.getUTCSeconds())}`

/** Plant (WIB) date as "20/11/2026", or "20/11/26" when short. */
function dmy(value: Date | null, short = false) {
  if (!value) return ''

  const wall = plantClock(value)
  const year = String(wall.getUTCFullYear())

  return `${two(wall.getUTCDate())}/${two(wall.getUTCMonth() + 1)}/${short ? year.slice(2) : year}`
}

/** "04:49:46 20-Nov-2026", the way the IN and OUT lines read. */
function weighedAt(value: Date | null) {
  if (!value) return ''

  const wall = plantClock(value)

  return `${hms(wall)} ${two(wall.getUTCDate())}-${MONTHS[wall.getUTCMonth()]}-${wall.getUTCFullYear()}`
}

function printedAt(value: Date) {
  return `${dmy(value)} ${hms(plantClock(value))}`
}

export function ticketText(ticket: TicketData) {
  const out: string[] = []

  const center = (text: string) => {
    for (const chunk of wrap(text.trim(), WIDTH)) out.push(pad(chunk, WIDTH, 'both'))
  }

  const rule = () => out.push('-'.repeat(WIDTH))
  const underline = () => out.push(' '.repeat(LABEL + 2) + '-'.repeat(14))

  const field = (label: string, value: string | null | undefined) => {
    const prefix = label === '' ? ' '.repeat(LABEL + 2) : `${pad(label, LABEL)}: `

    const chunks = wrap((value ?? '').trim(), WIDTH - prefix.length)

    ;(chunks.length ? chunks : ['']).forEach((chunk, index) => {
      out.push((index === 0 ? prefix : ' '.repeat(prefix.length)) + chunk)
    })
  }

  // A truck with several DOs lists each value under the one before, with the label on the first line.
  const fields = (label: string, values: string[]) => {
    if (!values.length) return field(label, '')

    values.forEach((value, index) => field(index === 0 ? label : '', value))
  }

  const weight = (label: string, value: string | number | null | undefined, note = '') => {
    const line = `${pad(label, LABEL)}: ${pad(kg(value), 10, 'left')} KG.`

    if (!note) out.push(line)
    else if (line.length + 1 + note.length <= WIDTH) out.push(`${line} ${note}`)
    else out.push(line, pad(note, WIDTH, 'left'))
  }

  const { company, weights, transport } = ticket

  center(company.name || `${company.code} / ${company.location}`)

  for (const line of company.address) center(line)

  center(company.isBondedZone ? 'KAWASAN BERIKAT/WEIGHBRIDGE TICKET' : 'WEIGHBRIDGE TICKET')
  rule()

  field('Document', ticket.reference)
  field('Date', dmy(ticket.reportDate))
  fields('DO No.', ticket.doNumbers)
  fields('Contract', ticket.contractNumbers)
  fields('PI/SI No', ticket.piNumbers)
  fields('Relation', ticket.relationNames)
  fields('R. Address', ticket.relationAddresses)
  field('D.Note', ticket.deliveryNote)
  fields('Commodity', ticket.commodities)
  fields('Trans.Type', ticket.transactionTypes)
  field('Description', ticket.ticketRemark)
  field('Add. Info', ticket.additionalInfo)
  rule()

  weight('Net Receipt', ticket.otherPartyNetKg)
  field('Oth.Pty.Dt', dmy(ticket.otherPartyDate, true))
  field('WB IN', weighedAt(weights.firstWeighedAt))
  field('WB OUT', weighedAt(weights.secondWeighedAt))
  weight('GROSS', weights.grossKg)
  weight('TARE', weights.tareKg)
  fields('PO', ticket.poNumbers)
  fields('STO', ticket.stoNumbers)
  underline()
  weight('RECEIVED', weights.receivedKg)
  weight('DEDUCTION', weights.deductionKg, `${Number(weights.deductionPercent).toFixed(2)}%`)
  underline()
  weight('NET', weights.netKg)
  weight('+/-', weights.differenceKg)

  if (ticket.doShares.length > 1) {
    underline()
    out.push('NET PER DO')

    // Each DO takes its own deduction from its share; without any, one net line per DO.
    const deducted = ticket.doShares.some((share) => Number(share.deductedKg) > 0)

    for (const share of ticket.doShares) {
      if (!deducted) {
        const amount = pad(kg(share.netKg), WIDTH - 20, 'left') + ' KG.'

        // A DO number too long for the left column gets its own line above its net.
        if (share.doNumber.length > 15) out.push(share.doNumber, pad(amount, WIDTH, 'left'))
        else out.push(pad(share.doNumber, 16) + amount)

        continue
      }

      out.push(share.doNumber)
      weight(' RECEIVED', share.receivedKg)
      weight(' DEDUCTION', share.deductedKg)
      weight(' NET', share.netKg)
    }
  }

  rule()

  field('Transporter', transport.transporterName ?? transport.transporterCode)
  field('Truck No.', transport.plateNumber)

  if (transport.tankerNumber) field('Tanker No.', transport.tankerNumber)

  field('Driver Name', transport.driverName)
  field('Seal', transport.sealNumber)

  if (ticket.container)
    field(
      'Container',
      [ticket.container.containerNumber, ticket.container.sealNumber].filter(Boolean).join(' '),
    )

  rule()

  out.push(pad('Jenis Mutu', 13) + pad('Estate', 10, 'left') + pad('Factory', 10, 'left'))

  for (const quality of ticket.qualities)
    out.push(
      pad(quality.name ?? quality.code, 13) +
        pad(quality.estateValue ?? '', 10, 'left') +
        pad(quality.factoryValue ?? '', 10, 'left'),
    )

  weight('Deduction', 0)
  field('L.Stuff', kg(0))
  field('Copy', two(ticket.copyNumber))
  rule()

  out.push(`${pad('PREPARED BY', 16, 'both')} ${pad('APPROVED BY', 16, 'both')}`)
  out.push('', '')
  out.push(`${pad(ticket.preparedBy ?? '', 16, 'both')} ${pad('', 16)}`)
  out.push(`${pad('-'.repeat(14), 16, 'both')} ${pad('-'.repeat(14), 16, 'both')}`)
  out.push('')
  center('TRANSPORTED BY')
  out.push('', '')
  center(transport.driverName ?? '')
  center('-'.repeat(20))
  center(transport.licenseNumber ?? '')
  rule()
  center(`Dicetak ${ticket.printedBy}`)
  center(printedAt(ticket.printedAt))

  return `${out.map((line) => line.trimEnd()).join('\n')}\n`
}
