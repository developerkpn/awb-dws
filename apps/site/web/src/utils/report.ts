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
    label: 'Tanggal/Jam Pengiriman',
    defaultChecked: true,
  },
  {
    key: 'doNumber',
    label: 'No DO',
    defaultChecked: true,
  },
  {
    key: 'contractNumber',
    label: 'No Kontrak',
    defaultChecked: true,
  },
  {
    key: 'stoNumber',
    label: 'No STO',
    defaultChecked: false,
  },
  {
    key: 'poNumber',
    label: 'No PO',
    defaultChecked: false,
  },
  {
    key: 'soNumber',
    label: 'SO No.',
    defaultChecked: false,
  },
  {
    key: 'commodityConversion',
    label: 'Konversi Komoditi',
    defaultChecked: false,
  },
  {
    key: 'otherPartyRef',
    label: 'Ref WB Kebun',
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
    label: 'Relasi',
    defaultChecked: true,
  },
  {
    key: 'relationName',
    label: 'Nama Relasi',
    defaultChecked: false,
  },
  {
    key: 'estate',
    label: 'kebun',
    defaultChecked: false,
  },
  {
    key: 'licenseNumber',
    label: 'No SIM',
    defaultChecked: true,
  },
  {
    key: 'driverName',
    label: 'Nama Supir',
    defaultChecked: true,
  },
  {
    key: 'deliveryNote',
    label: 'Delivery Note',
    defaultChecked: false,
  },
  {
    key: 'transporter',
    label: 'Pengangkutan',
    defaultChecked: false,
  },
  {
    key: 'transporterName',
    label: 'Nama Pengangkutan',
    defaultChecked: false,
  },
  {
    key: 'gunny',
    label: 'Goni',
    defaultChecked: false,
  },
  {
    key: 'copraCount',
    label: 'Jlh Kopra',
    defaultChecked: false,
  },
  {
    key: 'createdBy',
    label: 'Create By',
    defaultChecked: false,
  },
  // Column 3
  {
    key: 'commodityName',
    label: 'Nama Komoditi',
    defaultChecked: false,
  },
  {
    key: 'otherPartyQty',
    label: 'Kuantiti Other(kebun Qty)',
    defaultChecked: true,
  },
  {
    key: 'grossTare',
    label: 'Berat Kotor/Tara',
    defaultChecked: true,
  },
  {
    key: 'diff',
    label: 'Selisih',
    defaultChecked: true,
  },
  {
    key: 'differentHour',
    label: 'Different hour',
    defaultChecked: false,
  },
  {
    key: 'sealNumber',
    label: 'Segel',
    defaultChecked: false,
  },
  {
    key: 'deduction',
    label: 'Potongan',
    defaultChecked: false,
  },
  {
    key: 'changedBy',
    label: 'Change By',
    defaultChecked: false,
  },
  {
    key: 'lossKg',
    label: 'Loss in KG',
    defaultChecked: false,
  },
  // Column 4
  {
    key: 'loadingQty',
    label: 'Loading Quantity',
    defaultChecked: false,
  },
  {
    key: 'materialStuffing',
    label: 'Material Stuffing',
    defaultChecked: false,
  },
  {
    key: 'additionalInfo',
    label: 'Additional Info',
    defaultChecked: false,
  },
  {
    key: 'piSiNo',
    label: 'PI / SI No',
    defaultChecked: false,
  },
  {
    key: 'wbCode',
    label: 'WB Code',
    defaultChecked: false,
  },
  {
    key: 'doSap',
    label: 'DO SAP',
    defaultChecked: false,
  },
  {
    key: 'internalNo',
    label: 'Internal No',
    defaultChecked: false,
  },
  {
    key: 'ticketRemark',
    label: 'Keterangan Untuk Tiket',
    defaultChecked: true,
  },
  {
    key: 'reportRemark',
    label: 'Keterangan Untuk Laporan',
    defaultChecked: true,
  },
]

export const DEFAULT_WEIGHING_OPTIONS: WeighingOptionKey[] = WEIGHING_OPTIONS.filter(
  (option) => option.defaultChecked,
).map((option) => option.key)

const REPORT_DATE_LABELS: Record<ReportDirection, string> = {
  ALL: 'Tanggal Laporan',
  INBOUND: 'Tanggal Penerimaan',
  OUTBOUND: 'Tanggal Pengeluaran',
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
    label: 'No Ref',
    visible: always,
    value: (row) => row.referenceNumber,
  },
  {
    key: 'reportDate',
    label: 'Tanggal Penerimaan',
    visible: always,
    value: (row) => formatReportDate(row.reportDate),
  },
  {
    key: 'vendorSentDate',
    label: 'Tanggal Pengiriman Vendor',
    visible: has('deliveryDateTime'),
    value: (row) => formatReportDate(row.vendorSentAt),
  },
  {
    key: 'vendorSentTime',
    label: 'Waktu Pengiriman Vendor',
    visible: has('deliveryDateTime'),
    value: (row) => formatReportTime(row.vendorSentAt),
  },
  {
    key: 'firstDate',
    label: 'Tanggal 1st',
    group: 'weighing',
    visible: always,
    value: (row) => formatReportDate(row.firstWeighedAt),
  },
  {
    key: 'firstTime',
    label: 'Jam 1st',
    group: 'weighing',
    visible: always,
    value: (row) => formatReportTime(row.firstWeighedAt),
  },
  {
    key: 'secondDate',
    label: 'Tanggal 2nd',
    group: 'weighing',
    visible: always,
    value: (row) => formatReportDate(row.secondWeighedAt),
  },
  {
    key: 'secondTime',
    label: 'Jam 2nd',
    group: 'weighing',
    visible: always,
    value: (row) => formatReportTime(row.secondWeighedAt),
  },
  {
    key: 'differentHour',
    label: 'Different hour',
    visible: has('differentHour'),
    value: (row) => text(row.differentHour),
  },
  {
    key: 'doNumber',
    label: 'Nomor DO',
    visible: has('doNumber'),
    value: (row) => row.doNumber,
  },
  {
    key: 'contractNumber',
    label: 'Nomor Kontrak',
    visible: has('contractNumber'),
    value: (row) => text(row.contractNumber),
  },
  {
    key: 'piNumber',
    label: 'PI / SI No',
    visible: has('piSiNo'),
    value: (row) => text(row.piNumber),
  },
  {
    key: 'stoNumber',
    label: 'No STO',
    visible: has('stoNumber'),
    value: (row) => text(row.stoNumber),
  },
  {
    key: 'poNumber',
    label: 'No PO',
    visible: has('poNumber'),
    value: (row) => text(row.poNumber),
  },
  {
    key: 'soItem',
    label: 'SO No.',
    visible: has('soNumber'),
    value: (row) => text(row.soItem),
  },
  {
    key: 'doSapNumber',
    label: 'DO SAP',
    visible: has('doSap'),
    value: (row) => text(row.doSapNumber),
  },
  {
    key: 'firstWeighbridge',
    label: 'WB Code 1st',
    visible: has('wbCode'),
    value: (row) => text(row.firstWeighbridge),
  },
  {
    key: 'secondWeighbridge',
    label: 'WB Code 2nd',
    visible: has('wbCode'),
    value: (row) => text(row.secondWeighbridge),
  },
  {
    key: 'internalNumber',
    label: 'Internal No',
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
    label: 'Konversi Komoditi',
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
    label: 'Loading Quantity',
    align: 'right',
    visible: has('loadingQty'),
    value: weight((row) => row.loadingQuantityKg),
  },
  {
    key: 'materialStuffingKg',
    label: 'Material Stuffing',
    align: 'right',
    visible: has('materialStuffing'),
    value: weight((row) => row.materialStuffingKg),
  },
  {
    key: 'gunnyCount',
    label: 'Goni',
    align: 'right',
    visible: has('gunny'),
    value: weight((row) => row.gunnyCount),
  },
  {
    key: 'copraCount',
    label: 'Jlh Kopra',
    align: 'right',
    visible: has('copraCount'),
    value: weight((row) => row.copraCount),
  },
  {
    key: 'otherPartyReference',
    label: 'Ref WB Kebun',
    visible: has('otherPartyRef'),
    value: (row) => text(row.otherPartyReference),
  },
  {
    key: 'additionalInfo',
    label: 'Additional Info',
    visible: has('additionalInfo'),
    value: (row) => text(row.additionalInfo),
  },
  {
    key: 'commodity',
    label: 'Komoditi',
    visible: always,
    value: (row) => text(row.commodityCode),
  },
  {
    key: 'commodityName',
    label: 'Nama Komoditi',
    visible: has('commodityName'),
    value: (row) => text(row.commodityName),
  },
  {
    key: 'relation',
    label: 'Relasi',
    visible: has('relation'),
    value: (row) => text(row.relationCode),
  },
  {
    key: 'relationName',
    label: 'Nama Relasi',
    visible: has('relationName'),
    value: (row) => text(row.relationName),
  },
  {
    key: 'estate',
    label: 'Kebun',
    visible: has('estate'),
    value: (row) => text(row.estate),
  },
  {
    key: 'transporterCode',
    label: 'Pengangkutan',
    visible: has('transporter'),
    value: (row) => text(row.transporterCode),
  },
  {
    key: 'transporterName',
    label: 'Nama Pengangkutan',
    visible: has('transporterName'),
    value: (row) => text(row.transporterName),
  },
  {
    key: 'licenseNumber',
    label: 'Nomor SIM',
    visible: has('licenseNumber'),
    value: (row) => text(row.licenseNumber),
  },
  {
    key: 'driverName',
    label: 'Nama Supir',
    visible: has('driverName'),
    value: (row) => text(row.driverName),
  },
  {
    key: 'plateNumber',
    label: 'Nomor Truck',
    visible: always,
    value: (row) => row.plateNumber,
  },
  {
    key: 'deliveryNote',
    label: 'Delivery Note',
    visible: has('deliveryNote'),
    value: (row) => text(row.deliveryNote),
  },
  {
    key: 'sealNumber',
    label: 'Segel',
    visible: has('sealNumber'),
    value: (row) => text(row.sealNumber),
  },
  {
    key: 'otherPartyGross',
    label: 'Berat Kotor (Pihak Ketiga)',
    align: 'right',
    visible: (selected) => selected.has('otherPartyQty') && selected.has('grossTare'),
    value: weight((row) => row.otherPartyGrossKg),
    total: (totals) => formatKg(totals.otherPartyGrossKg),
  },
  {
    key: 'otherPartyTare',
    label: 'Tare (Pihak Ketiga)',
    align: 'right',
    visible: (selected) => selected.has('otherPartyQty') && selected.has('grossTare'),
    value: weight((row) => row.otherPartyTareKg),
    total: (totals) => formatKg(totals.otherPartyTareKg),
  },
  {
    key: 'otherPartyNet',
    label: 'NETT (Pihak Ketiga)',
    align: 'right',
    visible: has('otherPartyQty'),
    value: weight((row) => row.otherPartyNetKg),
    total: (totals) => formatKg(totals.otherPartyNetKg),
  },
  {
    key: 'factoryGross',
    label: 'Berat Kotor (Pabrik)',
    align: 'right',
    visible: has('grossTare'),
    value: weight((row) => row.factoryGrossKg),
    total: (totals) => formatKg(totals.factoryGrossKg),
  },
  {
    key: 'factoryTare',
    label: 'Tare (Pabrik)',
    align: 'right',
    visible: has('grossTare'),
    value: weight((row) => row.factoryTareKg),
    total: (totals) => formatKg(totals.factoryTareKg),
  },
  {
    key: 'factoryDeduction',
    label: 'Potongan',
    align: 'right',
    visible: has('deduction'),
    value: weight((row) => row.factoryDeductionKg),
    total: (totals) => formatKg(totals.factoryDeductionKg),
  },
  {
    key: 'factoryNet',
    label: 'NETT (Pabrik)',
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
    label: 'DIFF %',
    align: 'right',
    visible: has('diff'),
    value: (row) => text(row.diffPercent),
    total: (totals) => text(totals.diffPercent),
  },
  {
    key: 'lossKg',
    label: 'Loss in KG',
    align: 'right',
    visible: has('lossKg'),
    value: weight((row) => row.lossKg),
    total: (totals) => formatKg(totals.lossKg),
  },
  {
    key: 'ticketRemark',
    label: 'Keterangan Untuk Tiket',
    visible: has('ticketRemark'),
    value: (row) => text(row.ticketRemark),
  },
  {
    key: 'reportRemark',
    label: 'Keterangan Untuk Laporan',
    visible: has('reportRemark'),
    value: (row) => text(row.reportRemark),
  },
  {
    key: 'createdByName',
    label: 'Create By',
    visible: has('createdBy'),
    value: (row) => text(row.createdByName),
  },
  {
    key: 'revisedByName',
    label: 'Change By',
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
  const lines: string[][] = [['No', ...columns.map((column) => column.label)]]

  for (const group of groupWeighingRows(rows, groupBy)) {
    if (group.title) lines.push([group.title])

    group.rows.forEach((row, index) => {
      lines.push([String(index + 1), ...columns.map((column) => column.value(row))])
    })

    if (group.title) lines.push(csvTotalLine('Subtotal', columns, sumRows(group.rows)))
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
    label: 'Weighing list',
    description:
      'Weighings of goods received and issued, with the other party weights and the difference.',
  },
  {
    to: '/reports/la1',
    label: 'Receiving per supplier (LA1)',
    description: 'Truck-level receiving / issue details per commodity and supplier.',
  },
  {
    to: '/reports/outstanding-do',
    label: 'Outstanding DO',
    description: 'Report Outstanding DO/Contract (Good Receive / Good Issue).',
  },
  {
    to: '/reports/goods',
    label: 'Goods receive/issue',
    description:
      'Laporan Barang WB Sistem: harian, kumulatif harian/bulanan, dan rincian party/DO.',
  },
  {
    to: '/reports/qc',
    label: 'QC Report',
    description: 'Daftar QC: perbandingan nilai kualitas kebun dan pabrik per komoditi.',
  },
  {
    to: '/reports/driver-blacklist',
    label: 'Driver Blacklist Report',
    description:
      'Report Blacklist Driver: daftar supir yang diblacklist per perusahaan dan lokasi.',
  },
]
