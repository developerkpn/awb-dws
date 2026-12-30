import { t } from '@awb/i18n'
import ExcelJS from 'exceljs'
import type { SessionUser } from '@awb/contracts'
import { CustomError } from '@awb/server-core'
import { businessDate } from '../../lib/quantity'
import repository from './registration-report.repository'
import type {
  ReportExportQuery,
  ReportListQuery,
  ReportScope,
} from '../../types/registrationReport'

const REPORT_ROLES = ['CUSTOMER', 'VENDOR', 'ADMIN', 'LOGISTIC', 'COMMERCIAL'] as const
const MAX_EXPORT_ROWS = 10_000

async function resolveScope(user: SessionUser, partnerFilter?: string): Promise<ReportScope> {
  if (!REPORT_ROLES.includes(user.role as (typeof REPORT_ROLES)[number])) {
    throw new CustomError(t('registration_report.registration_report_is_not_available'), 403)
  }

  if (user.role === 'CUSTOMER') {
    if (partnerFilter) {
      throw new CustomError(t('registration_report.only_internal_accounts_can_filter'), 403)
    }

    return {
      allowedTypes: ['JUL'],
      partnerId: user.id,
      isInternal: false,
    }
  }

  if (user.role === 'VENDOR') {
    if (partnerFilter) {
      throw new CustomError(t('registration_report.only_internal_accounts_can_filter'), 403)
    }

    return {
      allowedTypes: ['BEL'],
      partnerId: user.id,
      isInternal: false,
    }
  }

  if (user.role === 'ADMIN') {
    return {
      allowedTypes: ['JUL', 'BEL'],
      isInternal: true,
    }
  }

  const plantIds = await repository.userPlantIds(user.id)

  return {
    allowedTypes: ['JUL', 'BEL'],
    plantIds,
    isInternal: true,
  }
}

function safeSpreadsheetText(value: string | null | undefined) {
  if (!value) return ''

  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
}

export default {
  async list(query: ReportListQuery, user: SessionUser) {
    const scope = await resolveScope(user, query.partnerId)

    return repository.list(query, scope)
  },

  async options(user: SessionUser) {
    const scope = await resolveScope(user)

    if (!scope.isInternal) {
      const assigned = await repository.userPlantIds(user.id)

      return repository.options({
        ...scope,
        plantIds: assigned,
      })
    }

    return repository.options(scope)
  },

  async exportExcel(query: ReportExportQuery, user: SessionUser) {
    const scope = await resolveScope(user, query.partnerId)
    const { total, rows } = await repository.exportRows(query, scope, MAX_EXPORT_ROWS)

    if (total > MAX_EXPORT_ROWS) {
      throw new CustomError(
        t('registration_report.export_matches_rows_exceeding', {
          total,
          MAX_EXPORT_ROWS,
        }),
        422,
      )
    }

    const workbook = new ExcelJS.Workbook()

    workbook.creator = 'AWB Downstream'
    workbook.created = new Date()

    const sheet = workbook.addWorksheet(t('registration_report.registration_report'), {
      views: [
        {
          state: 'frozen',
          ySplit: 1,
        },
      ],
    })

    sheet.columns = [
      {
        header: t('registration_report.registration_no'),
        key: 'registrationNumber',
        width: 24,
      },
      {
        header: t('registration_report.type'),
        key: 'type',
        width: 10,
      },
      {
        header: t('registration_report.do_po_no'),
        key: 'documentNumber',
        width: 18,
      },
      {
        header: t('registration_report.po_item'),
        key: 'documentItem',
        width: 12,
      },
      {
        header: t('registration_report.sto_no'),
        key: 'stoNumber',
        width: 16,
      },
      {
        header: t('registration_report.customer_vendor_code'),
        key: 'partnerCode',
        width: 20,
      },
      {
        header: t('registration_report.customer_vendor_name'),
        key: 'partnerName',
        width: 30,
      },
      {
        header: t('common.plant'),
        key: 'plantName',
        width: 24,
      },
      {
        header: t('registration_report.no_loading_note'),
        key: 'loadingNoteNumber',
        width: 22,
      },
      {
        header: t('registration_report.request_date'),
        key: 'requestDate',
        width: 16,
      },
      {
        header: t('registration_report.loading_date'),
        key: 'loadingDate',
        width: 16,
      },
      {
        header: t('registration_report.driver_licence'),
        key: 'driverLicenseNumber',
        width: 22,
      },
      {
        header: t('common.driver_name'),
        key: 'driverName',
        width: 24,
      },
      {
        header: t('registration_report.vehicle_plate'),
        key: 'vehiclePlateNumber',
        width: 18,
      },
      {
        header: t('registration_report.mode'),
        key: 'mediaTransport',
        width: 10,
      },
      {
        header: t('registration_report.planned_quantity'),
        key: 'plannedQuantity',
        width: 18,
      },
      {
        header: 'UoM',
        key: 'uom',
        width: 10,
      },
      {
        header: t('common.status'),
        key: 'status',
        width: 16,
      },
    ]

    sheet.getRow(1).font = {
      bold: true,
    }

    for (const row of rows) {
      sheet.addRow({
        registrationNumber: safeSpreadsheetText(row.registrationNumber),
        type: row.type,
        documentNumber: safeSpreadsheetText(row.documentNumber),
        documentItem: safeSpreadsheetText(row.documentItem),
        stoNumber: safeSpreadsheetText(row.stoNumber),
        partnerCode: safeSpreadsheetText(row.partner.code),
        partnerName: safeSpreadsheetText(row.partner.name),
        plantName: safeSpreadsheetText(
          row.plant.sapPlantCode ? `${row.plant.sapPlantCode} - ${row.plant.name}` : row.plant.name,
        ),
        loadingNoteNumber: safeSpreadsheetText(row.loadingNoteNumber),
        requestDate: row.requestDate,
        loadingDate: row.loadingDate ?? '',
        driverLicenseNumber: safeSpreadsheetText(row.driverLicenseNumber),
        driverName: safeSpreadsheetText(row.driverName),
        vehiclePlateNumber: safeSpreadsheetText(row.vehiclePlateNumber),
        mediaTransport: safeSpreadsheetText(row.mediaTransport),
        plannedQuantity: Number(row.plannedQuantity),
        uom: safeSpreadsheetText(row.uom),
        status: row.status,
      })
    }

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer())

    return {
      filename: `registration-report-${businessDate()}.xlsx`,
      buffer,
    }
  },
}
