import { PLANT_UTC_OFFSET_MS } from '../../lib/plant-time'
import { plate } from '../master/master.mappers'
import type { UpstreamTicket, ZwbParkRow } from '../../types/upstream'
import repository, { isUpstreamConfigured } from './upstream.repository'

const text = (value: string | null) => value?.trim() ?? ''

const kg = (value: number | null) =>
  value === null || !Number.isFinite(Number(value)) ? null : Number(value)

/** SAP writes DD.MM.YYYY and HH:MM:SS in the sending plant's wall clock, read here as WIB. */
function weighedAt(date: string | null, time: string | null) {
  const day = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text(date))

  if (!day) return null

  const clock = /^(\d{2})[:.](\d{2})[:.](\d{2})$/.exec(text(time)) ?? [null, '00', '00', '00']

  const utc = Date.UTC(
    Number(day[3]),
    Number(day[2]) - 1,
    Number(day[1]),
    Number(clock[1]),
    Number(clock[2]),
    Number(clock[3]),
  )

  return Number.isNaN(utc) ? null : new Date(utc - PLANT_UTC_OFFSET_MS)
}

function toTicket(row: ZwbParkRow): UpstreamTicket {
  const driver = text(row.DNAME)
  const isLicense = /^[\d\s-]+$/.test(driver)

  return {
    ticketNumber: text(row.WB_TICKET),
    isDispatch: text(row.INDC).toUpperCase() === 'O',
    fromPlant: text(row.MWERKS).toUpperCase(),
    toPlant: text(row.MWERKS_TO).toUpperCase(),
    weighedAt: weighedAt(row.WBDATE_OUT, row.WBTIME_OUT),
    plateNumber: plate(row.CPLATE) ?? '',
    driverLicenses: isLicense ? [...new Set([driver.replace(/[\s-]/g, ''), driver])] : [],
    driverName: isLicense ? '' : driver,
    transporterCode: text(row.TRANSP_CODE).toUpperCase(),
    estate: text(row.ESTNAM),
    sealNumber: text(row.SEALNO),
    salesOrder: text(row.VBELN_1),
    stoNumber: text(row.EBELN_STO),
    grossKg: kg(row.GROSS_QTY),
    tareKg: kg(row.TARRE_QTY),
    netBeforeDeductionKg: kg(row.NETBG_QTY),
    deductionKg: kg(row.GL_GRAD),
    netKg: kg(row.NETAG_QTY),
    qualities: {
      ffa: kg(row.FFA),
      moisture: kg(row.MOIST),
      dirt: kg(row.DIRT),
      dobi: kg(row.DOBI),
      broken: kg(row.BROKEN),
    },
  }
}

export default {
  isConfigured: isUpstreamConfigured,

  async ticket(ticketNumber: string): Promise<UpstreamTicket | null> {
    const row = await repository.ticket(ticketNumber)

    return row ? toTicket(row) : null
  },
}
