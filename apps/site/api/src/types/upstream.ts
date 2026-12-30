/** One ZWB_PARK row as Oracle returns it, with only the columns the plant reads. */
export interface ZwbParkRow {
  WB_TICKET: string
  INDC: string | null
  MWERKS: string | null
  MWERKS_TO: string | null
  WBDATE_OUT: string | null
  WBTIME_OUT: string | null
  CPLATE: string | null
  DNAME: string | null
  TRANSP_CODE: string | null
  ESTNAM: string | null
  SEALNO: string | null
  VBELN_1: string | null
  EBELN_STO: string | null
  GROSS_QTY: number | null
  TARRE_QTY: number | null
  NETBG_QTY: number | null
  GL_GRAD: number | null
  NETAG_QTY: number | null
  FFA: number | null
  MOIST: number | null
  DIRT: number | null
  DOBI: number | null
  BROKEN: number | null
}

/** A weighbridge ticket of an upstream plant, as the registration form uses it. */
export interface UpstreamTicket {
  ticketNumber: string
  isDispatch: boolean
  fromPlant: string
  toPlant: string
  weighedAt: Date | null
  plateNumber: string
  // DNAME mostly holds the SIM number (sometimes with dashes) and only rarely a name.
  driverLicenses: string[]
  driverName: string
  transporterCode: string
  estate: string
  sealNumber: string
  salesOrder: string
  stoNumber: string
  grossKg: number | null
  tareKg: number | null
  netBeforeDeductionKg: number | null
  deductionKg: number | null
  netKg: number | null
  qualities: {
    ffa: number | null
    moisture: number | null
    dirt: number | null
    dobi: number | null
    broken: number | null
  }
}
