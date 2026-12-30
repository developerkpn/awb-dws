import { t } from '@awb/i18n'
import type { WeighingListReportRow, WeighingListReportTotals } from '@awb/contracts'
import type {
  ReportDirection,
  WeighingColumn,
  WeighingGroupBy,
  WeighingOption,
  WeighingOptionKey,
} from '@/types/report'

/** Weight in kg with thousands separators, as WB.NET prints it. */
export function formatKg(value: string | null | undefined) {
  if (value === null || value === undefined || value === '') return ''

  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 3 })
}

/** 22/02/2026 from an ISO instant or a plain YYYY-MM-DD date. */
export function formatReportDate(value: string | null | undefined) {
  if (!value) return ''

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-')

    return `${day}/${month}/${year}`
  }

  return new Date(value).toLocaleDateString('en-GB')
}

export function formatReportTime(value: string | null | undefined) {
  if (!value) return ''

  return new Date(value).toLocaleTimeString('en-GB', { hour12: false })
}

const text = (value: string | null | undefined) => value ?? ''

const weight =
  (pick: (row: WeighingListReportRow) => string | null) => (row: WeighingListReportRow) =>
    formatKg(pick(row))

const always = () => true
const has = (key: WeighingOptionKey) => (selected: Set<WeighingOptionKey>) => selected.has(key)

/**
 * 38 column checkboxes for "Report List Weighing" (5 columns unused at K1 omitted:
 * 1xSTO, 1xDO STO, Transaksi Otomatis, Loss in Pack, Surat Pengiriman).
 */
export const WEIGHING_OPTIONS: WeighingOption[] = [
  // Column 1
  {
    key: 'deliveryDateTime',
    label: t('common.delivery_date_time'),
    defaultChecked: true,
  },
  {
    key: 'doNumber',
    label: t('common.do_no'),
    defaultChecked: true,
  },
  {
    key: 'contractNumber',
    label: t('common.contract_no'),
    defaultChecked: true,
  },
  {
    key: 'stoNumber',
    label: t('common.sto_no'),
    defaultChecked: false,
  },
  {
    key: 'poNumber',
    label: t('common.po_no'),
    defaultChecked: false,
  },
  {
    key: 'soNumber',
    label: t('common.so_no'),
    defaultChecked: false,
  },
  {
    key: 'commodityConversion',
    label: t('common.commodity_conversion'),
    defaultChecked: false,
  },
  {
    key: 'otherPartyRef',
    label: t('common.estate_wb_ref'),
    defaultChecked: false,
  },
  {
    key: 'qStandard',
    label: 'Q.Standard',
    defaultChecked: false,
  },
  // Column 2
  {
    key: 'relation',
    label: t('common.relation'),
    defaultChecked: true,
  },
  {
    key: 'relationName',
    label: t('common.relation_name'),
    defaultChecked: false,
  },
  {
    key: 'estate',
    label: t('common.kebun_2'),
    defaultChecked: false,
  },
  {
    key: 'licenseNumber',
    label: t('common.driver_licence_no_2'),
    defaultChecked: true,
  },
  {
    key: 'driverName',
    label: t('common.driver_name'),
    defaultChecked: true,
  },
  {
    key: 'deliveryNote',
    label: t('common.delivery_note_2'),
    defaultChecked: false,
  },
  {
    key: 'transporter',
    label: t('common.transporter_2'),
    defaultChecked: false,
  },
  {
    key: 'transporterName',
    label: t('common.transporter_name'),
    defaultChecked: false,
  },
  {
    key: 'gunny',
    label: t('common.gunny'),
    defaultChecked: false,
  },
  {
    key: 'copraCount',
    label: t('common.copra_count'),
    defaultChecked: false,
  },
  {
    key: 'createdBy',
    label: t('common.create_by'),
    defaultChecked: false,
  },
  // Column 3
  {
    key: 'commodityName',
    label: t('common.commodity_name'),
    defaultChecked: false,
  },
  {
    key: 'otherPartyQty',
    label: t('common.other_party_quantity_estate_qty'),
    defaultChecked: true,
  },
  {
    key: 'grossTare',
    label: t('common.gross_tare'),
    defaultChecked: true,
  },
  {
    key: 'diff',
    label: t('common.difference'),
    defaultChecked: true,
  },
  {
    key: 'differentHour',
    label: t('common.different_hour'),
    defaultChecked: false,
  },
  {
    key: 'sealNumber',
    label: t('common.seal'),
    defaultChecked: false,
  },
  {
    key: 'deduction',
    label: t('common.deduction_2'),
    defaultChecked: false,
  },
  {
    key: 'changedBy',
    label: t('common.change_by'),
    defaultChecked: false,
  },
  {
    key: 'lossKg',
    label: t('common.loss_in_kg'),
    defaultChecked: false,
  },
  // Column 4
  {
    key: 'loadingQty',
    label: t('common.loading_quantity'),
    defaultChecked: false,
  },
  {
    key: 'materialStuffing',
    label: t('common.material_stuffing'),
    defaultChecked: false,
  },
  {
    key: 'additionalInfo',
    label: t('common.additional_info_2'),
    defaultChecked: false,
  },
  {
    key: 'piSiNo',
    label: t('common.pi_si_no'),
    defaultChecked: false,
  },
  {
    key: 'wbCode',
    label: t('common.wb_code'),
    defaultChecked: false,
  },
  {
    key: 'doSap',
    label: t('common.sap_do'),
    defaultChecked: false,
  },
  {
    key: 'internalNo',
    label: t('common.internal_no'),
    defaultChecked: false,
  },
  {
    key: 'ticketRemark',
    label: t('common.remark_for_ticket'),
    defaultChecked: true,
  },
  {
    key: 'reportRemark',
    label: t('common.remark_for_report'),
    defaultChecked: true,
  },
]

export const DEFAULT_WEIGHING_OPTIONS: WeighingOptionKey[] = WEIGHING_OPTIONS.filter(
  (option) => option.defaultChecked,
).map((option) => option.key)

const REPORT_DATE_LABELS: Record<ReportDirection, string> = {
  ALL: t('common.report_date_2'),
  INBOUND: t('common.receive_date'),
  OUTBOUND: t('common.issue_date'),
}

export function getWeighingColumns(direction: ReportDirection): WeighingColumn[] {
  const reportDateLabel = REPORT_DATE_LABELS[direction]

  return WEIGHING_COLUMNS.map((column) =>
    column.key === 'reportDate'
      ? {
          ...column,
          label: reportDateLabel,
        }
      : column,
  )
}

export const WEIGHING_COLUMNS: WeighingColumn[] = [
  {
    key: 'transactionCode',
    label: 'TX',
    visible: always,
    value: (row) => row.transactionCode,
  },
  {
    key: 'referenceNumber',
    label: t('common.ref_no'),
    visible: always,
    value: (row) => row.referenceNumber,
  },
  {
    key: 'reportDate',
    label: t('common.receive_date'),
    visible: always,
    value: (row) => formatReportDate(row.reportDate),
  },
  {
    key: 'vendorSentDate',
    label: t('common.vendor_delivery_date'),
    visible: has('deliveryDateTime'),
    value: (row) => formatReportDate(row.vendorSentAt),
  },
  {
    key: 'vendorSentTime',
    label: t('common.vendor_delivery_time'),
    visible: has('deliveryDateTime'),
    value: (row) => formatReportTime(row.vendorSentAt),
  },
  {
    key: 'firstDate',
    label: t('common.1st_date'),
    group: 'weighing',
    visible: always,
    value: (row) => formatReportDate(row.firstWeighedAt),
  },
  {
    key: 'firstTime',
    label: t('common.1st_time'),
    group: 'weighing',
    visible: always,
    value: (row) => formatReportTime(row.firstWeighedAt),
  },
  {
    key: 'secondDate',
    label: t('common.2nd_date'),
    group: 'weighing',
    visible: always,
    value: (row) => formatReportDate(row.secondWeighedAt),
  },
  {
    key: 'secondTime',
    label: t('common.2nd_time'),
    group: 'weighing',
    visible: always,
    value: (row) => formatReportTime(row.secondWeighedAt),
  },
  {
    key: 'differentHour',
    label: t('common.different_hour'),
    visible: has('differentHour'),
    value: (row) => text(row.differentHour),
  },
  {
    key: 'doNumber',
    label: t('common.do_number'),
    visible: has('doNumber'),
    value: (row) => row.doNumber,
  },
  {
    key: 'contractNumber',
    label: t('common.contract_number'),
    visible: has('contractNumber'),
    value: (row) => text(row.contractNumber),
  },
  {
    key: 'piNumber',
    label: t('common.pi_si_no'),
    visible: has('piSiNo'),
    value: (row) => text(row.piNumber),
  },
  {
    key: 'stoNumber',
    label: t('common.sto_no'),
    visible: has('stoNumber'),
    value: (row) => text(row.stoNumber),
  },
  {
    key: 'poNumber',
    label: t('common.po_no'),
    visible: has('poNumber'),
    value: (row) => text(row.poNumber),
  },
  {
    key: 'soItem',
    label: t('common.so_no'),
    visible: has('soNumber'),
    value: (row) => text(row.soItem),
  },
  {
    key: 'doSapNumber',
    label: t('common.sap_do'),
    visible: has('doSap'),
    value: (row) => text(row.doSapNumber),
  },
  {
    key: 'firstWeighbridge',
    label: t('common.wb_code_1st'),
    visible: has('wbCode'),
    value: (row) => text(row.firstWeighbridge),
  },
  {
    key: 'secondWeighbridge',
    label: t('common.wb_code_2nd'),
    visible: has('wbCode'),
    value: (row) => text(row.secondWeighbridge),
  },
  {
    key: 'internalNumber',
    label: t('common.internal_no'),
    visible: has('internalNo'),
    value: (row) => text(row.internalNumber),
  },
  {
    key: 'qStandard',
    label: 'Q.Standard',
    visible: has('qStandard'),
    value: (row) => text(row.qStandard),
  },
  {
    key: 'conversion',
    label: t('common.commodity_conversion'),
    align: 'right',
    visible: has('commodityConversion'),
    value: (row) => {
      const formatted = formatKg(row.conversionNetKg)

      if (!formatted) return ''

      return row.conversionUnit ? `${formatted} ${row.conversionUnit}` : formatted
    },
  },
  {
    key: 'loadingQuantityKg',
    label: t('common.loading_quantity'),
    align: 'right',
    visible: has('loadingQty'),
    value: weight((row) => row.loadingQuantityKg),
  },
  {
    key: 'materialStuffingKg',
    label: t('common.material_stuffing'),
    align: 'right',
    visible: has('materialStuffing'),
    value: weight((row) => row.materialStuffingKg),
  },
  {
    key: 'gunnyCount',
    label: t('common.gunny'),
    align: 'right',
    visible: has('gunny'),
    value: weight((row) => row.gunnyCount),
  },
  {
    key: 'copraCount',
    label: t('common.copra_count'),
    align: 'right',
    visible: has('copraCount'),
    value: weight((row) => row.copraCount),
  },
  {
    key: 'otherPartyReference',
    label: t('common.estate_wb_ref'),
    visible: has('otherPartyRef'),
    value: (row) => text(row.otherPartyReference),
  },
  {
    key: 'additionalInfo',
    label: t('common.additional_info_2'),
    visible: has('additionalInfo'),
    value: (row) => text(row.additionalInfo),
  },
  {
    key: 'commodity',
    label: t('common.commodity_2'),
    visible: always,
    value: (row) => text(row.commodityCode),
  },
  {
    key: 'commodityName',
    label: t('common.commodity_name'),
    visible: has('commodityName'),
    value: (row) => text(row.commodityName),
  },
  {
    key: 'relation',
    label: t('common.relation'),
    visible: has('relation'),
    value: (row) => text(row.relationCode),
  },
  {
    key: 'relationName',
    label: t('common.relation_name'),
    visible: has('relationName'),
    value: (row) => text(row.relationName),
  },
  {
    key: 'estate',
    label: t('common.estate_2'),
    visible: has('estate'),
    value: (row) => text(row.estate),
  },
  {
    key: 'transporterCode',
    label: t('common.transporter_2'),
    visible: has('transporter'),
    value: (row) => text(row.transporterCode),
  },
  {
    key: 'transporterName',
    label: t('common.transporter_name'),
    visible: has('transporterName'),
    value: (row) => text(row.transporterName),
  },
  {
    key: 'licenseNumber',
    label: t('common.driver_licence_no'),
    visible: has('licenseNumber'),
    value: (row) => text(row.licenseNumber),
  },
  {
    key: 'driverName',
    label: t('common.driver_name'),
    visible: has('driverName'),
    value: (row) => text(row.driverName),
  },
  {
    key: 'plateNumber',
    label: t('common.truck_number'),
    visible: always,
    value: (row) => row.plateNumber,
  },
  {
    key: 'deliveryNote',
    label: t('common.delivery_note_2'),
    visible: has('deliveryNote'),
    value: (row) => text(row.deliveryNote),
  },
  {
    key: 'sealNumber',
    label: t('common.seal'),
    visible: has('sealNumber'),
    value: (row) => text(row.sealNumber),
  },
  {
    key: 'otherPartyGross',
    label: t('common.gross_third_party'),
    align: 'right',
    visible: (selected) => selected.has('otherPartyQty') && selected.has('grossTare'),
    value: weight((row) => row.otherPartyGrossKg),
    total: (totals) => formatKg(totals.otherPartyGrossKg),
  },
  {
    key: 'otherPartyTare',
    label: t('common.tare_third_party'),
    align: 'right',
    visible: (selected) => selected.has('otherPartyQty') && selected.has('grossTare'),
    value: weight((row) => row.otherPartyTareKg),
    total: (totals) => formatKg(totals.otherPartyTareKg),
  },
  {
    key: 'otherPartyNet',
    label: t('common.nett_third_party'),
    align: 'right',
    visible: has('otherPartyQty'),
    value: weight((row) => row.otherPartyNetKg),
    total: (totals) => formatKg(totals.otherPartyNetKg),
  },
  {
    key: 'factoryGross',
    label: t('common.gross_factory'),
    align: 'right',
    visible: has('grossTare'),
    value: weight((row) => row.factoryGrossKg),
    total: (totals) => formatKg(totals.factoryGrossKg),
  },
  {
    key: 'factoryTare',
    label: t('common.tare_factory'),
    align: 'right',
    visible: has('grossTare'),
    value: weight((row) => row.factoryTareKg),
    total: (totals) => formatKg(totals.factoryTareKg),
  },
  {
    key: 'factoryDeduction',
    label: t('common.deduction_2'),
    align: 'right',
    visible: has('deduction'),
    value: weight((row) => row.factoryDeductionKg),
    total: (totals) => formatKg(totals.factoryDeductionKg),
  },
  {
    key: 'factoryNet',
    label: t('common.nett_factory'),
    align: 'right',
    visible: always,
    value: weight((row) => row.factoryNetKg),
    total: (totals) => formatKg(totals.factoryNetKg),
  },
  {
    key: 'diff',
    label: 'DIFF',
    align: 'right',
    visible: has('diff'),
    value: weight((row) => row.diffKg),
    total: (totals) => formatKg(totals.diffKg),
  },
  {
    key: 'diffPercent',
    label: t('common.diff'),
    align: 'right',
    visible: has('diff'),
    value: (row) => text(row.diffPercent),
    total: (totals) => text(totals.diffPercent),
  },
  {
    key: 'lossKg',
    label: t('common.loss_in_kg'),
    align: 'right',
    visible: has('lossKg'),
    value: weight((row) => row.lossKg),
    total: (totals) => formatKg(totals.lossKg),
  },
  {
    key: 'ticketRemark',
    label: t('common.remark_for_ticket'),
    visible: has('ticketRemark'),
    value: (row) => text(row.ticketRemark),
  },
  {
    key: 'reportRemark',
    label: t('common.remark_for_report'),
    visible: has('reportRemark'),
    value: (row) => text(row.reportRemark),
  },
  {
    key: 'createdByName',
    label: t('common.create_by'),
    visible: has('createdBy'),
    value: (row) => text(row.createdByName),
  },
  {
    key: 'revisedByName',
    label: t('common.change_by'),
    visible: has('changedBy'),
    value: (row) => text(row.revisedByName),
  },
]

/** Spreadsheets run a cell that starts with these characters as a formula. */
const csvCell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value

  return `"${safe.replace(/"/g, '""')}"`
}

export function groupWeighingRows(rows: WeighingListReportRow[], groupBy: WeighingGroupBy) {
  if (groupBy === 'NONE') {
    return [
      {
        title: '',
        rows,
      },
    ]
  }

  const groups = new Map<string, WeighingListReportRow[]>()

  for (const row of rows) {
    const key = row.commodityCode ?? '—'

    groups.set(key, [...(groups.get(key) ?? []), row])
  }

  return [...groups.entries()].map(([title, items]) => ({
    title: `${title}${items[0]?.commodityName ? ` - ${items[0].commodityName}` : ''}`,
    rows: items,
  }))
}

function csvTotalLine(label: string, columns: WeighingColumn[], totals: WeighingListReportTotals) {
  return [label, ...columns.map((column) => column.total?.(totals) ?? '')]
}

export function toCsv(lines: string[][]) {
  return lines.map((line) => line.map(csvCell).join(',')).join('\r\n')
}

export function weighingCsv(
  columns: WeighingColumn[],
  rows: WeighingListReportRow[],
  totals: WeighingListReportTotals,
  groupBy: WeighingGroupBy = 'NONE',
) {
  const lines: string[][] = [[t('report.no_2'), ...columns.map((column) => column.label)]]

  for (const group of groupWeighingRows(rows, groupBy)) {
    if (group.title) lines.push([group.title])

    group.rows.forEach((row, index) => {
      lines.push([String(index + 1), ...columns.map((column) => column.value(row))])
    })

    if (group.title) lines.push(csvTotalLine(t('common.subtotal'), columns, sumRows(group.rows)))
  }

  if (rows.length > 0) lines.push(csvTotalLine('TOTAL', columns, totals))

  return toCsv(lines)
}

export function downloadCsv(filename: string, content: string) {
  const url = URL.createObjectURL(
    new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' }),
  )

  const link = document.createElement('a')

  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** Standalone HTML export matching the classic WB.NET table layout. */
export function downloadReportHtml(filename: string, title: string, element: HTMLElement | null) {
  if (!element) return

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta http-equiv="X-UA-Compatible" content="IE=edge" />
<title>${escapeHtml(title)}</title>
<style>
  body {
    font-family: Verdana, Arial, sans-serif;
    font-size: 12px;
    color: #004080;
    background-color: #ffffff;
    margin: 20px;
  }
  h2 {
    font-size: 18px;
    font-weight: 700;
    margin: 0 0 8px 0;
    color: #004080;
  }
  p {
    margin: 2px 0;
  }
  table {
    border-collapse: collapse;
    width: 100%;
    margin-top: 12px;
    font-size: 12px;
    color: #004080;
  }
  th, td {
    border: 1px solid #000000;
    padding: 4px 6px;
    white-space: nowrap;
  }
  th {
    background-color: #f3f4f6;
    font-weight: 700;
    text-align: center;
  }
  thead th {
    background-color: #f3f4f6;
    font-weight: 700;
    text-align: center;
  }
  .border-0 { border: 0 !important; }
  .p-0 { padding: 0 !important; }
  .h-3 { height: 12px; }
  .bg-white { background-color: #ffffff; }
  .text-right { text-align: right; }
  .text-center { text-align: center; }
  .font-bold { font-weight: 700; }
  .font-semibold { font-weight: 600; }
  .bg-stone-100 { background-color: #f3f4f6; }
  .bg-stone-50 { background-color: #f9fafb; }
  .text-rose-700 { color: #be123c; }
  .print-unbounded { overflow: visible !important; max-height: none !important; }
  .grid { display: flex; justify-content: space-between; margin-top: 32px; text-align: center; }
  .grid > div { flex: 1; }
  .grid-cols-3 .mx-auto { margin-left: auto; margin-right: auto; }
  .grid-cols-3 .mt-14 { margin-top: 56px; }
  .grid-cols-3 .mt-1 { margin-top: 4px; }
  .grid-cols-3 .w-40,
  .grid-cols-3 .w-44 { width: 176px; }
  .grid-cols-3 .border-b { border-bottom: 1px solid #004080; }
  .grid-cols-3 .font-medium,
  .grid-cols-3 .font-semibold { font-weight: 700; }
  .no-print { display: none !important; }
</style>
</head>
<body>
${element.innerHTML}
</body>
</html>`

  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  const link = document.createElement('a')

  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export const today = () => new Date().toLocaleDateString('en-CA')

/** Totals of a subset of rows (a commodity group); the server totals cover the whole report. */
export function sumRows(rows: WeighingListReportRow[]): WeighingListReportTotals {
  const sum = (pick: (row: WeighingListReportRow) => string | null) =>
    rows.reduce((total, row) => total + Number(pick(row) ?? 0), 0)

  const diff = sum((row) => row.diffKg)
  const otherPartyNet = sum((row) => row.otherPartyNetKg)

  return {
    rowCount: rows.length,
    otherPartyGrossKg: String(sum((row) => row.otherPartyGrossKg)),
    otherPartyTareKg: String(sum((row) => row.otherPartyTareKg)),
    otherPartyNetKg: String(otherPartyNet),
    factoryGrossKg: String(sum((row) => row.factoryGrossKg)),
    factoryTareKg: String(sum((row) => row.factoryTareKg)),
    factoryReceivedKg: String(sum((row) => row.factoryReceivedKg)),
    factoryDeductionKg: String(sum((row) => row.factoryDeductionKg)),
    factoryNetKg: String(sum((row) => row.factoryNetKg)),
    diffKg: String(diff),
    diffPercent: otherPartyNet ? ((diff * 100) / otherPartyNet).toFixed(2) : null,
    lossKg: String(sum((row) => row.lossKg)),
  }
}

/** Reports in the menu; the other WB.NET reports are added here as they are built. */
export const REPORT_LIST = [
  {
    to: '/reports/weighing-list',
    label: t('common.weighing_list'),
    description: t('common.weighings_of_goods_received'),
  },
  {
    to: '/reports/la1',
    label: t('common.receiving_per_supplier_la1'),
    description: t('common.truck_level_receiving_issue_details'),
  },
  {
    to: '/reports/outstanding-do',
    label: t('common.outstanding_do'),
    description: t('common.outstanding_do_contract_report_goods'),
  },
  {
    to: '/reports/goods',
    label: t('common.goods_receive_issue'),
    description: t('common.wb_system_goods_report_daily'),
  },
  {
    to: '/reports/qc',
    label: t('common.qc_report'),
    description: t('common.qc_list_estate_and_factory'),
  },
  {
    to: '/reports/driver-blacklist',
    label: t('common.driver_blacklist_report'),
    description: t('common.driver_blacklist_report_drivers_blacklisted'),
  },
]
