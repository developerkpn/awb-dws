import oracledb from 'oracledb'
import { CustomError } from '@awb/server-core'
import { env } from '../../config/env'
import type { ZwbParkRow } from '../../types/upstream'

let pool: Promise<oracledb.Pool> | undefined

export const isUpstreamConfigured = () =>
  Boolean(env.SAP_ORACLE_CONNECT_STRING && env.SAP_ORACLE_USERNAME && env.SAP_ORACLE_PASSWORD)

const getPool = () => {
  if (!isUpstreamConfigured())
    throw new CustomError('Upstream tickets cannot be read on this plant yet', 503)

  return (pool ??= oracledb
    .createPool({
      user: env.SAP_ORACLE_USERNAME,
      password: env.SAP_ORACLE_PASSWORD,
      connectString: env.SAP_ORACLE_CONNECT_STRING,
      poolMin: 0,
      poolMax: 2,
      queueTimeout: 8000,
    })
    .catch(() => {
      pool = undefined
      throw new CustomError('The upstream ticket list (SAPBRIDGE) is unavailable', 502)
    }))
}

const COLUMNS = [
  'WB_TICKET',
  'INDC',
  'MWERKS',
  'MWERKS_TO',
  'WBDATE_OUT',
  'WBTIME_OUT',
  'CPLATE',
  'DNAME',
  'TRANSP_CODE',
  'ESTNAM',
  'SEALNO',
  'VBELN_1',
  'EBELN_STO',
  'GROSS_QTY',
  'TARRE_QTY',
  'NETBG_QTY',
  'GL_GRAD',
  'NETAG_QTY',
  'FFA',
  'MOIST',
  'DIRT',
  'DOBI',
  'BROKEN',
] as const

export default {
  /** The ZWB_PARK row of a ticket number; WB_TICKET is indexed and unique in practice. */
  async ticket(ticketNumber: string): Promise<ZwbParkRow | null> {
    const connection = await (await getPool()).getConnection().catch(() => {
      throw new CustomError('The upstream ticket list (SAPBRIDGE) is unavailable', 502)
    })

    connection.callTimeout = 15_000

    try {
      const result = await connection.execute<ZwbParkRow>(
        `SELECT ${COLUMNS.join(', ')} FROM ZWB_PARK WHERE WB_TICKET = :ticket FETCH FIRST 1 ROWS ONLY`,
        { ticket: ticketNumber },
        { outFormat: oracledb.OUT_FORMAT_OBJECT },
      )

      return result.rows?.[0] ?? null
    } catch {
      throw new CustomError('Reading the upstream ticket failed; try again', 502)
    } finally {
      await connection.close()
    }
  },
}
