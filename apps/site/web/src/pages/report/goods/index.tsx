import { Fragment, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import {
  isWithinOneMonthRange,
  type GoodsReportQuery,
  type GoodsReportRow,
  type GoodsReportTotals,
  type GoodsReportType,
} from '@awb/contracts'
import ErrorState from '@/components/ErrorState'
import LoadingState from '@/components/LoadingState'
import { useMasterList } from '@/hooks/master'
import { useRegistrationSettings } from '@/hooks/registration'
import { useGoodsReport, useQStandardOptions } from '@/hooks/report'
import type {
  DailyCommodityGroup,
  GoodsColumn,
  GoodsFormState,
  GoodsLookupKind,
  GoodsOption,
  GoodsOptionKey,
} from '@/types/report'
import { Button } from '@/ui/Button'
import { PageHeader } from '@/ui/Card'
import { Field, FormError, Input } from '@/ui/Field'
import { Modal } from '@/ui/Modal'
import { ArrowLeft, Download, Print } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import {
  downloadCsv,
  downloadReportHtml,
  formatKg,
  formatReportDate,
  formatReportTime,
  toCsv,
  today,
} from '@/utils/report'

const INITIAL: GoodsFormState = {
  from: today(),
  to: today(),
  timeFrom: '',
  timeTo: '',
  direction: 'INBOUND',
  plateRegion: 'KALBAR',
  reportType: 'DAILY',
  transactionCode: '',
  referenceNumber: '',
  transporterCode: '',
  commodityCode: '',
  doNumber: '',
  tankCode: '',
  qStandardOnly: false,
  qStandard: '',
  nonQStandardOnly: false,
  sortBy: 'DO_NUMBER',
  minRemainingParty: '',
  includeOpen: false,
}

/** 50 column checkboxes for "Laporan Barang WB Sistem" (columns unused at K1 omitted). */
const GOODS_OPTIONS: GoodsOption[] = [
  {
    key: 'doSoNumber',
    label: 'DO/SO No.',
    defaultChecked: true,
  },
  {
    key: 'contractNumber',
    label: 'Contract No.',
    defaultChecked: false,
  },
  {
    key: 'party',
    label: 'Party',
    defaultChecked: true,
  },
  {
    key: 'stoNumber',
    label: 'No STO',
    defaultChecked: false,
  },
  {
    key: 'poNumber',
    label: 'PO No.',
    defaultChecked: false,
  },
  {
    key: 'time',
    label: 'Jam',
    defaultChecked: true,
  },
  {
    key: 'differentHour',
    label: 'Selisih Jam',
    defaultChecked: false,
  },
  {
    key: 'sealNumber',
    label: 'Segel',
    defaultChecked: false,
  },
  {
    key: 'returnKg',
    label: 'Return in KG',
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
    label: 'Estate',
    defaultChecked: false,
  },
  {
    key: 'qStandard',
    label: 'Q.Standard',
    defaultChecked: false,
  },
  {
    key: 'wbCode',
    label: 'WB Code',
    defaultChecked: false,
  },
  {
    key: 'otherPartyRef',
    label: 'Other Party Ref',
    defaultChecked: false,
  },
  {
    key: 'returnPack',
    label: 'Return in Pack',
    defaultChecked: false,
  },

  {
    key: 'otherPartyQty',
    label: 'Kuantiti Other(Qty Kebun)',
    defaultChecked: false,
  },
  {
    key: 'estateQuality',
    label: 'Kualitas Kebun',
    defaultChecked: false,
  },
  {
    key: 'deliveryDateTime',
    label: 'Tanggal/Jam Pengiriman',
    defaultChecked: true,
  },
  {
    key: 'registrationDateTime',
    label: 'Tanggal/Jam Registrasi',
    defaultChecked: false,
  },
  {
    key: 'deduction',
    label: 'Tampilkan Potongan',
    defaultChecked: false,
  },
  {
    key: 'createdBy',
    label: 'Create By',
    defaultChecked: false,
  },
  {
    key: 'yellowPlate',
    label: 'Yellow Plate',
    defaultChecked: false,
  },
  {
    key: 'direction',
    label: 'Outbound/Inbound',
    defaultChecked: false,
  },
  {
    key: 'lossKg',
    label: 'Loss in KG',
    defaultChecked: false,
  },

  {
    key: 'grossTare',
    label: 'Berat Kotor/Tara',
    defaultChecked: true,
  },
  {
    key: 'factoryQuality',
    label: 'Kualitas Pabrik',
    defaultChecked: false,
  },
  {
    key: 'weightDiff',
    label: 'Selisih Berat',
    defaultChecked: false,
  },
  {
    key: 'tank',
    label: 'Tank',
    defaultChecked: false,
  },
  {
    key: 'gunnyAsDeduction',
    label: 'Tampilan Goni Sebagai Potong',
    defaultChecked: false,
  },
  {
    key: 'changedBy',
    label: 'Change By',
    defaultChecked: false,
  },
  {
    key: 'commodityName',
    label: 'Nama Komoditi',
    defaultChecked: false,
  },
  {
    key: 'registrationInOut',
    label: 'Registration In & Out',
    defaultChecked: false,
  },
  {
    key: 'doSap',
    label: 'DO SAP',
    defaultChecked: true,
  },
  {
    key: 'doSapItem',
    label: 'DO SAP Item',
    defaultChecked: true,
  },

  {
    key: 'licenseNumber',
    label: 'No SIM',
    defaultChecked: true,
  },
  {
    key: 'ticketRemark',
    label: 'Keterangan Untuk Tiket',
    defaultChecked: false,
  },
  {
    key: 'reportRemark',
    label: 'Keterangan Untuk Laporan',
    defaultChecked: false,
  },
  {
    key: 'additionalInfo',
    label: 'Additional Info',
    defaultChecked: false,
  },
  {
    key: 'loadingQty',
    label: 'Loading Quantity',
    defaultChecked: false,
  },
  {
    key: 'qualityDeductionKg',
    label: 'Quality Deduction KG',
    defaultChecked: false,
  },
  {
    key: 'internalNo',
    label: 'Internal No',
    defaultChecked: false,
  },

  {
    key: 'driverName',
    label: 'Nama Supir',
    defaultChecked: true,
  },
  {
    key: 'deliveryNote',
    label: 'Delivery Note',
    defaultChecked: true,
  },
  {
    key: 'commodityConversion',
    label: 'Konversi Komoditi',
    defaultChecked: false,
  },
  {
    key: 'piSiNo',
    label: 'PI / SI No',
    defaultChecked: false,
  },
  {
    key: 'materialStuffing',
    label: 'Material Stuffing',
    defaultChecked: false,
  },
  {
    key: 'showOsUntilToday',
    label: 'Show OS, Until Today in Total Vendor',
    defaultChecked: false,
  },
]

const DEFAULT_OPTIONS = GOODS_OPTIONS.filter((o) => o.defaultChecked).map((o) => o.key)

const has = (key: GoodsOptionKey) => (selected: Set<GoodsOptionKey>) => selected.has(key)

const sumField = (rows: GoodsReportRow[], pick: (r: GoodsReportRow) => string | null) => {
  let total = 0
  let any = false

  for (const r of rows) {
    const raw = pick(r)

    if (raw !== null && raw !== '') {
      total += Number(raw)
      any = true
    }
  }

  return any ? formatKg(String(total)) : ''
}

function buildColumns(direction: 'INBOUND' | 'OUTBOUND'): GoodsColumn[] {
  return [
    {
      key: 'reportDate',
      label: direction === 'INBOUND' ? 'Tanggal Penerimaan' : 'Tanggal Pengeluaran',
      visible: () => true,
      value: (r) => formatReportDate(r.reportDate),
    },
    {
      key: 'deliveryDateTime',
      label: 'Tanggal Pengiriman Vendor',
      visible: has('deliveryDateTime'),
      value: (r) => (r.vendorSentAt ? formatReportDate(r.vendorSentAt) : ''),
    },
    {
      key: 'time',
      label: 'Jam 1st',
      group: 'time',
      visible: has('time'),
      value: (r) => formatReportTime(r.firstWeighedAt),
    },
    {
      key: 'time2',
      label: 'Jam 2nd',
      group: 'time',
      visible: has('time'),
      value: (r) => formatReportTime(r.secondWeighedAt),
    },
    {
      key: 'differentHour',
      label: 'Selisih Jam',
      visible: has('differentHour'),
      value: (r) => r.differentHour ?? '',
    },
    {
      key: 'registrationDateTime',
      label: 'Tanggal/Jam Registrasi',
      visible: has('registrationDateTime'),
      value: (r) =>
        r.registeredAt
          ? `${formatReportDate(r.registeredAt)} ${formatReportTime(r.registeredAt)}`
          : '',
    },
    {
      key: 'registrationInOut',
      label: 'Registration In & Out',
      visible: has('registrationInOut'),
      value: (r) =>
        r.registeredAt
          ? `${formatReportTime(r.registeredAt)} - ${formatReportTime(r.checkedOutAt)}`
          : '',
    },
    {
      key: 'referenceNumber',
      label: 'No Ref',
      visible: () => true,
      value: (r) => r.referenceNumber,
    },
    {
      key: 'transactionCode',
      label: 'Tx.',
      visible: () => true,
      value: (r) => r.transactionCode,
    },
    {
      key: 'direction',
      label: 'Outbound/Inbound',
      visible: has('direction'),
      value: (r) => (r.direction === 'I' ? 'Inbound' : r.direction === 'O' ? 'Outbound' : ''),
    },
    {
      key: 'commodityCode',
      label: 'Komoditi',
      visible: () => true,
      value: (r) => r.commodityCode ?? '',
    },
    {
      key: 'commodityName',
      label: 'Nama Komoditi',
      visible: has('commodityName'),
      value: (r) => r.commodityName ?? '',
    },
    {
      key: 'driverName',
      label: 'Nama Supir',
      visible: has('driverName'),
      value: (r) => r.driverName ?? '',
    },
    {
      key: 'licenseNumber',
      label: 'Nomor SIM',
      visible: has('licenseNumber'),
      value: (r) => r.licenseNumber ?? '',
    },
    {
      key: 'relationCode',
      label: 'Kode Relasi',
      visible: has('relation'),
      value: (r) => r.relationCode ?? '',
    },
    {
      key: 'relationName',
      label: 'Nama Relasi',
      visible: has('relationName'),
      value: (r) => r.relationName ?? '',
    },
    {
      key: 'estate',
      label: 'Estate',
      visible: has('estate'),
      value: (r) => r.estate ?? '',
    },
    {
      key: 'doNumber',
      label: 'Nomor DO',
      visible: has('doSoNumber'),
      value: (r) => r.doNumber,
    },
    {
      key: 'contractNumber',
      label: 'Contract No.',
      visible: has('contractNumber'),
      value: (r) => r.contractNumber ?? '',
    },
    {
      key: 'stoNumber',
      label: 'No STO',
      visible: has('stoNumber'),
      value: (r) => r.stoNumber ?? '',
    },
    {
      key: 'poNumber',
      label: 'PO No.',
      visible: has('poNumber'),
      value: (r) => r.poNumber ?? '',
    },
    {
      key: 'piNumber',
      label: 'PI / SI No',
      visible: has('piSiNo'),
      value: (r) => r.piNumber ?? '',
    },
    {
      key: 'doSapNumber',
      label: 'DO SAP',
      visible: has('doSap'),
      value: (r) => r.doSapNumber ?? '',
    },
    {
      key: 'doSapItem',
      label: 'Barang DO SAP',
      visible: has('doSapItem'),
      value: (r) => r.doSapItem ?? '',
    },
    {
      key: 'deliveryNote',
      label: 'Delivery Note',
      visible: has('deliveryNote'),
      value: (r) => r.deliveryNote ?? '',
    },
    {
      key: 'internalNumber',
      label: 'Internal No',
      visible: has('internalNo'),
      value: (r) => r.internalNumber ?? '',
    },
    {
      key: 'wbCode',
      label: 'WB Code',
      visible: has('wbCode'),
      value: (r) => r.wbCode ?? '',
    },
    {
      key: 'tank',
      label: 'Tank',
      visible: has('tank'),
      value: (r) => r.tank ?? '',
    },
    {
      key: 'qStandard',
      label: 'Q.Standard',
      visible: has('qStandard'),
      value: (r) => r.qStandard ?? '',
    },
    {
      key: 'transporterCode',
      label: 'Pengangkutan',
      visible: has('transporter'),
      value: (r) => r.transporterCode ?? '',
    },
    {
      key: 'transporterName',
      label: 'Nama Pengangkutan',
      visible: has('transporterName'),
      value: (r) => r.transporterName ?? '',
    },
    {
      key: 'plateNumber',
      label: 'Nomor Truck',
      visible: () => true,
      value: (r) => r.plateNumber,
    },
    {
      key: 'yellowPlate',
      label: 'Yellow Plate',
      visible: has('yellowPlate'),
      value: (r) => (r.yellowPlate ? 'Y' : ''),
    },
    {
      key: 'partyKg',
      label: 'Party',
      align: 'right',
      visible: has('party'),
      value: (r) => formatKg(r.partyKg),
    },
    {
      key: 'weightedInKg',
      label: 'Weighted In',
      align: 'right',
      visible: (s, t) =>
        (s.has('party') || s.has('showOsUntilToday')) && (t === 'DAILY' || t === 'DO_DETAILS'),
      value: (r) => formatKg(r.weightedInKg),
    },
    {
      key: 'otherPartyRef',
      label: 'Other Party Ref',
      visible: has('otherPartyRef'),
      value: (r) => r.otherPartyReference ?? '',
    },
    {
      key: 'otherPartyNetKg',
      label: 'Qty Kebun',
      align: 'right',
      visible: has('otherPartyQty'),
      value: (r) => formatKg(r.otherPartyNetKg),
      total: (t) => formatKg(t.otherPartyNetKg),
      sumRows: (rows) => sumField(rows, (r) => r.otherPartyNetKg),
    },
    {
      key: 'factoryGrossKg',
      label: 'Berat Kotor',
      group: 'weight',
      align: 'right',
      visible: has('grossTare'),
      value: (r) => formatKg(r.factoryGrossKg),
      total: (t) => formatKg(t.factoryGrossKg),
      sumRows: (rows) => sumField(rows, (r) => r.factoryGrossKg),
    },
    {
      key: 'factoryTareKg',
      label: 'Tare',
      group: 'weight',
      align: 'right',
      visible: has('grossTare'),
      value: (r) => formatKg(r.factoryTareKg),
      total: (t) => formatKg(t.factoryTareKg),
      sumRows: (rows) => sumField(rows, (r) => r.factoryTareKg),
    },
    {
      key: 'factoryNetKg',
      label: 'NET',
      group: 'weight',
      align: 'right',
      visible: () => true,
      value: (r) => formatKg(r.factoryNetKg),
      total: (t) => formatKg(t.factoryNetKg),
      sumRows: (rows) => sumField(rows, (r) => r.factoryNetKg),
    },
    {
      key: 'subTotalKg',
      label: 'Sub',
      group: 'pabrik',
      align: 'right',
      visible: (s, t) => (s.has('party') || s.has('showOsUntilToday')) && t === 'DAILY',
      value: (r) => formatKg(r.subTotalKg),
    },
    {
      key: 'uTodayKg',
      label: 'U/ Today',
      group: 'pabrik',
      align: 'right',
      visible: (s, t) =>
        (s.has('party') || s.has('showOsUntilToday')) && (t === 'DAILY' || t === 'DO_DETAILS'),
      value: (r) => formatKg(r.uTodayKg),
    },
    {
      key: 'outstandingKg',
      label: 'Outstanding',
      group: 'pabrik',
      align: 'right',
      visible: (s, t) =>
        (s.has('party') || s.has('showOsUntilToday')) && (t === 'DAILY' || t === 'DO_DETAILS'),
      value: (r) => formatKg(r.outstandingKg),
    },
    {
      key: 'deductionKg',
      label: 'Potongan',
      align: 'right',
      visible: has('deduction'),
      value: (r) => formatKg(r.deductionKg),
      total: (t) => formatKg(t.deductionKg),
      sumRows: (rows) => sumField(rows, (r) => r.deductionKg),
    },
    {
      key: 'gunnyAsDeductionKg',
      label: 'Goni sbg Potong',
      align: 'right',
      visible: has('gunnyAsDeduction'),
      value: (r) => formatKg(r.gunnyAsDeductionKg),
      sumRows: (rows) => sumField(rows, (r) => r.gunnyAsDeductionKg),
    },
    {
      key: 'qualityDeductionKg',
      label: 'Quality Deduction KG',
      align: 'right',
      visible: has('qualityDeductionKg'),
      value: (r) => formatKg(r.qualityDeductionKg),
      sumRows: (rows) => sumField(rows, (r) => r.qualityDeductionKg),
    },
    {
      key: 'diffKg',
      label: 'Selisih Berat',
      align: 'right',
      visible: has('weightDiff'),
      value: (r) => formatKg(r.diffKg),
      total: (t) => formatKg(t.diffKg),
      sumRows: (rows) => sumField(rows, (r) => r.diffKg),
    },
    {
      key: 'returnKg',
      label: 'Return in KG',
      align: 'right',
      visible: has('returnKg'),
      value: (r) => formatKg(r.returnKg),
      total: (t) => formatKg(t.returnKg),
      sumRows: (rows) => sumField(rows, (r) => r.returnKg),
    },
    {
      key: 'returnPack',
      label: 'Return in Pack',
      align: 'right',
      visible: has('returnPack'),
      value: (r) => formatKg(r.returnPack),
      total: (t) => formatKg(t.returnPack),
      sumRows: (rows) => sumField(rows, (r) => r.returnPack),
    },
    {
      key: 'lossKg',
      label: 'Loss in KG',
      align: 'right',
      visible: has('lossKg'),
      value: (r) => formatKg(r.lossKg),
      total: (t) => formatKg(t.lossKg),
      sumRows: (rows) => sumField(rows, (r) => r.lossKg),
    },
    {
      key: 'estateQuality',
      label: 'Kualitas Kebun',
      visible: has('estateQuality'),
      value: (r) => r.estateQuality ?? '',
    },
    {
      key: 'factoryQuality',
      label: 'Kualitas Pabrik',
      visible: has('factoryQuality'),
      value: (r) => r.factoryQuality ?? '',
    },
    {
      key: 'loadingQuantityKg',
      label: 'Loading Quantity',
      align: 'right',
      visible: has('loadingQty'),
      value: (r) => formatKg(r.loadingQuantityKg),
    },
    {
      key: 'conversion',
      label: 'Konversi Komoditi',
      align: 'right',
      visible: has('commodityConversion'),
      value: (r) => {
        const f = formatKg(r.conversionNetKg)

        return f ? (r.conversionUnit ? `${f} ${r.conversionUnit}` : f) : ''
      },
    },
    {
      key: 'materialStuffingKg',
      label: 'Material Stuffing',
      align: 'right',
      visible: has('materialStuffing'),
      value: (r) => formatKg(r.materialStuffingKg),
    },
    {
      key: 'sealNumber',
      label: 'Segel',
      visible: has('sealNumber'),
      value: (r) => r.sealNumber ?? '',
    },
    {
      key: 'ticketRemark',
      label: 'Keterangan Tiket',
      visible: has('ticketRemark'),
      value: (r) => r.ticketRemark ?? '',
    },
    {
      key: 'reportRemark',
      label: 'Keterangan Laporan',
      visible: has('reportRemark'),
      value: (r) => r.reportRemark ?? '',
    },
    {
      key: 'additionalInfo',
      label: 'Additional Info',
      visible: has('additionalInfo'),
      value: (r) => r.additionalInfo ?? '',
    },
    {
      key: 'createdByName',
      label: 'Create By',
      visible: has('createdBy'),
      value: (r) => r.createdByName ?? '',
    },
    {
      key: 'changedByName',
      label: 'Change By',
      visible: has('changedBy'),
      value: (r) => r.changedByName ?? '',
    },
  ]
}

const REPORT_SUBTITLES: Record<GoodsReportType, string> = {
  DAILY: 'DAILY REPORT',
  CUMULATIVE_DAILY: 'CUMULATIVE DAILY REPORT',
  CUMULATIVE_MONTHLY: 'CUMULATIVE MONTHLY REPORT',
  DO_DETAILS: 'DO DETAILS',
}

const CELL = 'border border-stone-300 px-2 py-1 whitespace-nowrap'

function groupDailyRows(rows: GoodsReportRow[]): DailyCommodityGroup[] {
  const result: DailyCommodityGroup[] = []

  for (const row of rows) {
    const comCode = row.commodityCode || '-'
    const relCode = row.relationCode || '-'
    const doNum = row.doNumber || '-'

    let comGroup = result.find((g) => g.commodityCode === comCode)

    if (!comGroup) {
      comGroup = {
        commodityCode: comCode,
        vendors: [],
        rows: [],
      }

      result.push(comGroup)
    }

    comGroup.rows.push(row)

    let venGroup = comGroup.vendors.find((v) => v.relationCode === relCode)

    if (!venGroup) {
      venGroup = {
        relationCode: relCode,
        dos: [],
        rows: [],
      }

      comGroup.vendors.push(venGroup)
    }

    venGroup.rows.push(row)

    let doGroup = venGroup.dos.find((d) => d.doNumber === doNum)

    if (!doGroup) {
      doGroup = {
        doNumber: doNum,
        rows: [],
      }

      venGroup.dos.push(doGroup)
    }

    doGroup.rows.push(row)
  }

  return result
}

function buildGoodsCsvSubtotalRow(
  label: string,
  columns: GoodsColumn[],
  rows: GoodsReportRow[],
  includeOsCols: boolean,
): string[] {
  const lastRow = rows[rows.length - 1]

  return [
    label,
    '',
    ...columns.slice(1).map((c) => {
      if (c.sumRows) return c.sumRows(rows)

      if (includeOsCols && lastRow) {
        if (c.key === 'subTotalKg') return formatKg(lastRow.subTotalKg)

        if (c.key === 'uTodayKg') return formatKg(lastRow.uTodayKg)

        if (c.key === 'outstandingKg') return formatKg(lastRow.outstandingKg)
      }

      return ''
    }),
  ]
}

function buildGoodsCsvLines(
  reportType: GoodsReportType,
  rows: GoodsReportRow[],
  totals: GoodsReportTotals,
  columns: GoodsColumn[],
): string[][] {
  const header = ['No.', ...columns.map((c) => c.label)]

  if (reportType !== 'DAILY') {
    return [
      header,
      ...rows.map((row, idx) => [String(idx + 1), ...columns.map((c) => c.value(row))]),
      ['T O T A L', ...columns.map((c) => c.total?.(totals) ?? '')],
    ]
  }

  const lines: string[][] = [header]

  for (const comGroup of groupDailyRows(rows)) {
    lines.push([`Kode Komoditi : ${comGroup.commodityCode}`])

    for (const venGroup of comGroup.vendors) {
      lines.push([`Relasi : ${venGroup.relationCode}`])

      for (const doGroup of venGroup.dos) {
        lines.push([`Nomor DO : ${doGroup.doNumber}`])

        for (let idx = 0; idx < doGroup.rows.length; idx++) {
          const row = doGroup.rows[idx]!

          lines.push([String(idx + 1), ...columns.map((c) => c.value(row))])
        }

        lines.push(
          buildGoodsCsvSubtotalRow(
            `Sub Total of DO/SO ${doGroup.doNumber}`,
            columns,
            doGroup.rows,
            true,
          ),
        )
      }

      lines.push(
        buildGoodsCsvSubtotalRow(
          `Sub Total of Vendor ${venGroup.relationCode}`,
          columns,
          venGroup.rows,
          false,
        ),
      )
    }

    lines.push(
      buildGoodsCsvSubtotalRow(
        `Sub Total of Commodity ${comGroup.commodityCode}`,
        columns,
        comGroup.rows,
        false,
      ),
    )
  }

  lines.push(['GRAND TOTAL', '', ...columns.slice(1).map((c) => c.total?.(totals) ?? '')])

  return lines
}

function GoodsTableHeadRows({ columns }: { columns: GoodsColumn[] }) {
  const hasTimeGroup = columns.some((c) => c.group === 'time')
  const hasPabrikGroup = columns.some((c) => c.group === 'weight' || c.group === 'pabrik')

  if (!hasTimeGroup && !hasPabrikGroup) {
    return (
      <tr className="bg-stone-100 text-center font-semibold">
        <th className={CELL}>No.</th>
        {columns.map((c) => (
          <th key={c.key} className={CELL}>
            {c.label}
          </th>
        ))}
      </tr>
    )
  }

  if (!hasPabrikGroup) {
    const topCells: ReactNode[] = [
      <th key="no" className={CELL} rowSpan={2}>
        No.
      </th>,
    ]

    const subCells: ReactNode[] = []

    for (let i = 0; i < columns.length; i++) {
      const col = columns[i]!

      if (col.group === 'time') {
        let span = 1

        while (i + span < columns.length && columns[i + span]?.group === 'time') span++

        topCells.push(
          <th key={`grp-time-${i}`} className={`${CELL} text-center`} colSpan={span}>
            Weighing In &amp; Out
          </th>,
        )

        for (let j = 0; j < span; j++) {
          const sub = columns[i + j]!

          subCells.push(
            <th key={sub.key} className={CELL}>
              {sub.label}
            </th>,
          )
        }

        i += span - 1
      } else {
        topCells.push(
          <th key={col.key} className={CELL} rowSpan={2}>
            {col.label}
          </th>,
        )
      }
    }

    return (
      <>
        <tr className="bg-stone-100 text-center font-semibold">{topCells}</tr>
        <tr className="bg-stone-100 text-center font-semibold">{subCells}</tr>
      </>
    )
  }

  const row1: ReactNode[] = [
    <th key="no" className={CELL} rowSpan={3}>
      No.
    </th>,
  ]

  const row2: ReactNode[] = []
  const row3: ReactNode[] = []

  for (let i = 0; i < columns.length; i++) {
    const col = columns[i]!

    if (col.group === 'time') {
      let span = 1

      while (i + span < columns.length && columns[i + span]?.group === 'time') span++

      row1.push(
        <th key={`grp-time-${i}`} className={`${CELL} text-center`} colSpan={span} rowSpan={2}>
          Weighing In &amp; Out
        </th>,
      )

      for (let j = 0; j < span; j++) {
        const sub = columns[i + j]!

        row3.push(
          <th key={sub.key} className={CELL}>
            {sub.label}
          </th>,
        )
      }

      i += span - 1
    } else if (col.group === 'weight' || col.group === 'pabrik') {
      let pabrikSpan = 1

      while (
        i + pabrikSpan < columns.length &&
        (columns[i + pabrikSpan]?.group === 'weight' || columns[i + pabrikSpan]?.group === 'pabrik')
      ) {
        pabrikSpan++
      }

      row1.push(
        <th key={`grp-pabrik-${i}`} className={`${CELL} text-center`} colSpan={pabrikSpan}>
          Pabrik
        </th>,
      )

      for (let j = 0; j < pabrikSpan; j++) {
        const sub = columns[i + j]!

        if (sub.group === 'weight') {
          let weightSpan = 1

          while (j + weightSpan < pabrikSpan && columns[i + j + weightSpan]?.group === 'weight') {
            weightSpan++
          }

          row2.push(
            <th key={`grp-weight-${i + j}`} className={`${CELL} text-center`} colSpan={weightSpan}>
              Weight
            </th>,
          )

          for (let k = 0; k < weightSpan; k++) {
            const wCol = columns[i + j + k]!

            row3.push(
              <th key={wCol.key} className={CELL}>
                {wCol.label}
              </th>,
            )
          }

          j += weightSpan - 1
        } else {
          row2.push(
            <th key={sub.key} className={CELL} rowSpan={2}>
              {sub.label}
            </th>,
          )
        }
      }

      i += pabrikSpan - 1
    } else {
      row1.push(
        <th key={col.key} className={CELL} rowSpan={3}>
          {col.label}
        </th>,
      )
    }
  }

  return (
    <>
      <tr className="bg-stone-100 text-center font-semibold">{row1}</tr>
      <tr className="bg-stone-100 text-center font-semibold">{row2}</tr>
      <tr className="bg-stone-100 text-center font-semibold">{row3}</tr>
    </>
  )
}

function GoodsTableHead({ columns }: { columns: GoodsColumn[] }) {
  return (
    <thead className="sticky top-0 z-10 bg-stone-100">
      <GoodsTableHeadRows columns={columns} />
    </thead>
  )
}

function firstSummaryColumnIndex(columns: GoodsColumn[]) {
  const idx = columns.findIndex(
    (c) => c.sumRows || c.key === 'subTotalKg' || c.key === 'uTodayKg' || c.key === 'outstandingKg',
  )

  return idx === -1 ? 1 : idx
}

function renderSubtotalRow(
  key: string,
  label: string,
  columns: GoodsColumn[],
  rows: GoodsReportRow[],
  includeOsCols: boolean,
) {
  const lastRow = rows[rows.length - 1]
  const firstSumIdx = firstSummaryColumnIndex(columns)

  return (
    <tr key={key} className="bg-stone-50 font-semibold">
      <td className={CELL} colSpan={1 + firstSumIdx}>
        {label}
      </td>
      {columns.slice(firstSumIdx).map((c) => {
        let val = ''

        if (c.sumRows) {
          val = c.sumRows(rows)
        } else if (includeOsCols && lastRow) {
          if (c.key === 'subTotalKg') val = formatKg(lastRow.subTotalKg)
          else if (c.key === 'uTodayKg') val = formatKg(lastRow.uTodayKg)
          else if (c.key === 'outstandingKg') val = formatKg(lastRow.outstandingKg)
        }

        return (
          <td key={c.key} className={`${CELL} ${c.align === 'right' ? 'text-right' : ''}`}>
            {val}
          </td>
        )
      })}
    </tr>
  )
}

export default function GoodsReport() {
  const [form, setForm] = useState(INITIAL)
  const [visible, setVisible] = useState<GoodsOptionKey[]>(DEFAULT_OPTIONS)
  const [mode, setMode] = useState<'filter' | 'preview'>('filter')
  const [applied, setApplied] = useState<GoodsReportQuery | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [lookupKind, setLookupKind] = useState<GoodsLookupKind | null>(null)
  const reportRef = useRef<HTMLDivElement>(null)

  const query = useGoodsReport(applied)
  const report = query.data
  const activeType = report?.reportType ?? form.reportType
  const selectedSet = new Set(visible)
  const columns = buildColumns(form.direction).filter((c) => c.visible(selectedSet, activeType))
  const allSelected = GOODS_OPTIONS.every((o) => selectedSet.has(o.key))

  const set = <K extends keyof GoodsFormState>(key: K, value: GoodsFormState[K]) =>
    setForm((cur) => ({
      ...cur,
      [key]: value,
    }))

  const toggle = (key: GoodsOptionKey) =>
    setVisible((cur) => (cur.includes(key) ? cur.filter((i) => i !== key) : [...cur, key]))

  const toggleAll = () => setVisible(allSelected ? [] : GOODS_OPTIONS.map((o) => o.key))

  const submit = (event: SyntheticEvent) => {
    event.preventDefault()

    if (!form.from || !form.to) return setFormError('Enter the start and end date.')

    if (form.to < form.from) return setFormError('The end date must be on or after the start date.')

    if (!isWithinOneMonthRange(form.from, form.to))
      return setFormError('The date range cannot exceed 1 month.')

    setFormError(null)

    setApplied({
      from: form.from,
      to: form.to,
      timeFrom: form.timeFrom || undefined,
      timeTo: form.timeTo || undefined,
      direction: form.direction,
      plateRegion: form.plateRegion,
      reportType: form.reportType,
      transactionCode: form.transactionCode.trim() || undefined,
      referenceNumber: form.referenceNumber.trim() || undefined,
      transporterCode: form.transporterCode.trim() || undefined,
      commodityCode: form.commodityCode.trim() || undefined,
      doNumber: form.doNumber.trim() || undefined,
      tankCode: form.tankCode.trim() || undefined,
      qStandardOnly: form.qStandardOnly,
      qStandard: form.qStandardOnly && form.qStandard.trim() ? form.qStandard.trim() : undefined,
      nonQStandardOnly: form.nonQStandardOnly,
      sortBy: form.sortBy,
      minRemainingParty: form.minRemainingParty.trim() ? Number(form.minRemainingParty) : undefined,
      includeOpen: form.includeOpen,
    })

    setMode('preview')
  }

  return (
    <div className="space-y-6">
      {mode === 'filter' && (
        <div className="no-print">
          <PageHeader
            title="Goods receive/issue"
            subtitle="Laporan Barang WB Sistem — Harian, Kumulatif Harian, Kumulatif Bulanan, dan DO Details."
          />
        </div>
      )}

      {mode === 'filter' ? (
        <form
          onSubmit={submit}
          className="no-print space-y-5 rounded-2xl border border-stone-200 p-5"
        >
          <div className="flex flex-wrap gap-8 border-b border-stone-200 pb-4">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-stone-600">Transaction</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['INBOUND', 'Penerimaan'],
                    ['OUTBOUND', 'Pengeluaran'],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="direction"
                      checked={form.direction === value}
                      onChange={() => set('direction', value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-stone-600">KB / Non KB</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['ALL', 'All'],
                    ['KALBAR', 'KB'],
                    ['NON_KALBAR', 'Non KB'],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="plateRegion"
                      checked={form.plateRegion === value}
                      onChange={() => set('plateRegion', value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-stone-600">Nama Laporan</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['DAILY', 'Laporan Harian'],
                    ['CUMULATIVE_DAILY', 'Kumulatif Harian'],
                    ['CUMULATIVE_MONTHLY', 'Kumulatif Bulanan'],
                    ['DO_DETAILS', 'DO Details'],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="reportType"
                      checked={form.reportType === value}
                      onChange={() => set('reportType', value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Field label="Date" required>
              <Input type="date" value={form.from} onChange={(e) => set('from', e.target.value)} />
            </Field>
            <Field label="Jam">
              <Input
                type="time"
                value={form.timeFrom}
                onChange={(e) => set('timeFrom', e.target.value)}
              />
            </Field>
            <Field label="Sampai" required hint="Maksimal 1 bulan">
              <Input type="date" value={form.to} onChange={(e) => set('to', e.target.value)} />
            </Field>
            <Field label="Jam">
              <Input
                type="time"
                value={form.timeTo}
                onChange={(e) => set('timeTo', e.target.value)}
              />
            </Field>

            <Field label="Tipe Transaksi">
              <div className="flex gap-1.5">
                <Input
                  placeholder="BEL / JUL..."
                  value={form.transactionCode}
                  onChange={(e) => set('transactionCode', e.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLookupKind('transactionType')}
                >
                  ...
                </Button>
              </div>
            </Field>
            <Field label="Ref No">
              <Input
                placeholder="EUK1..."
                value={form.referenceNumber}
                onChange={(e) => set('referenceNumber', e.target.value)}
              />
            </Field>
            <Field label="Transporter">
              <div className="flex gap-1.5">
                <Input
                  value={form.transporterCode}
                  onChange={(e) => set('transporterCode', e.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLookupKind('transporter')}
                >
                  ...
                </Button>
              </div>
            </Field>
            <Field label="Commodity">
              <div className="flex gap-1.5">
                <Input
                  placeholder="8010-10.11102"
                  value={form.commodityCode}
                  onChange={(e) => set('commodityCode', e.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLookupKind('commodity')}
                >
                  ...
                </Button>
              </div>
            </Field>

            <Field label="DO No.">
              <div className="flex gap-1.5">
                <Input value={form.doNumber} onChange={(e) => set('doNumber', e.target.value)} />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLookupKind('doNumber')}
                >
                  ...
                </Button>
              </div>
            </Field>
            <Field label="Tank">
              <Input value={form.tankCode} onChange={(e) => set('tankCode', e.target.value)} />
            </Field>
            <Field label="Q.Standard">
              <div className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  aria-label="Filter Q.Standard"
                  checked={form.qStandardOnly}
                  onChange={(e) => {
                    const checked = e.target.checked

                    setForm((cur) => ({
                      ...cur,
                      qStandardOnly: checked,
                      nonQStandardOnly: checked ? false : cur.nonQStandardOnly,
                    }))
                  }}
                />
                <Input
                  disabled={!form.qStandardOnly}
                  placeholder="Nilai Q.Standard..."
                  value={form.qStandard}
                  onChange={(e) => set('qStandard', e.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setLookupKind('qStandard')}
                >
                  ...
                </Button>
              </div>
            </Field>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.nonQStandardOnly}
                  onChange={(e) => {
                    const checked = e.target.checked

                    setForm((cur) => ({
                      ...cur,
                      nonQStandardOnly: checked,
                      qStandardOnly: checked ? false : cur.qStandardOnly,
                    }))
                  }}
                />
                Non Q.Standard
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-stone-200 bg-stone-50/50 p-4">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-stone-600">Diurut Berdasarkan</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['DO_NUMBER', 'No DO'],
                    ['CONTRACT', 'Kontrak'],
                    ['RELATION', 'Relasi'],
                    ['ESTATE', 'Kebun'],
                    ['TANK', 'Tank'],
                    ['PO_NUMBER', 'No PO'],
                    ['COMMODITY', 'Komoditi'],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="sortBy"
                      checked={form.sortBy === value}
                      onChange={() => set('sortBy', value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-3 text-sm">
              <span className="whitespace-nowrap font-medium text-stone-700">
                Sisa Partai Minimal
              </span>
              <Input
                type="number"
                className="w-40"
                value={form.minRemainingParty}
                onChange={(e) => set('minRemainingParty', e.target.value)}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={allSelected} onChange={toggleAll} />
              Checked / Unchecked All ({visible.length} dari {GOODS_OPTIONS.length})
            </label>
            <Button type="submit" isLoading={query.isFetching}>
              Proses
            </Button>
          </div>

          <details open>
            <summary className="cursor-pointer text-sm font-medium text-stone-700">
              Tampilan Kolom
            </summary>
            <div
              className="mt-3 grid grid-flow-col gap-x-6 gap-y-2 overflow-x-auto pb-1"
              style={{ gridTemplateRows: 'repeat(10, minmax(0, auto))' }}
            >
              {GOODS_OPTIONS.map((option) => (
                <label
                  key={option.key}
                  className="flex items-center gap-2 whitespace-nowrap text-sm"
                >
                  <input
                    type="checkbox"
                    checked={selectedSet.has(option.key)}
                    onChange={() => toggle(option.key)}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </details>

          <div className="flex flex-wrap gap-6 border-t border-stone-200 pt-3 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.includeOpen}
                onChange={(e) => set('includeOpen', e.target.checked)}
              />
              Termasuk Truk Gantung
            </label>
          </div>

          <FormError message={formError} />
        </form>
      ) : (
        <section className="space-y-4">
          <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                size="sm"
                icon={<ArrowLeft />}
                onClick={() => setMode('filter')}
              >
                Ubah Filter
              </Button>
              <p className="text-xs text-stone-600">
                <strong className="text-stone-900">
                  {form.direction === 'INBOUND' ? 'Penerimaan' : 'Pengeluaran'}
                </strong>{' '}
                · {formatReportDate(applied?.from)} s/d {formatReportDate(applied?.to)}
                {report && (
                  <>
                    {' '}
                    · <strong className="text-stone-900">{report.totals.rowCount} records</strong>
                  </>
                )}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={<Download />}
                disabled={!report?.rows.length}
                onClick={() => {
                  if (!report) return

                  const lines = buildGoodsCsvLines(
                    report.reportType,
                    report.rows,
                    report.totals,
                    columns,
                  )

                  downloadCsv(
                    `goods-${report.reportType.toLowerCase()}-${report.from}-${report.to}.csv`,
                    toCsv(lines),
                  )
                }}
              >
                Export CSV
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<Download />}
                disabled={!report?.rows.length}
                onClick={() =>
                  report &&
                  downloadReportHtml(
                    `goods-${report.reportType.toLowerCase()}-${report.from}-${report.to}.html`,
                    form.direction === 'INBOUND'
                      ? 'WEIGHING LIST OF GOODS RECEIVE'
                      : 'WEIGHING LIST OF GOODS ISSUE',
                    reportRef.current,
                  )
                }
              >
                Export HTML
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<Print />}
                disabled={!report}
                onClick={() => window.print()}
              >
                Print
              </Button>
            </div>
          </div>

          {query.isPending && <LoadingState message="Memuat laporan barang..." />}

          {query.isError && (
            <ErrorState
              message={getErrorMessage(query.error, 'Unable to load the report.')}
              onRetry={() => void query.refetch()}
            />
          )}

          {report && (
            <div
              ref={reportRef}
              className="print-area space-y-2 rounded-2xl border border-stone-200 bg-white p-5"
            >
              <h2 className="text-lg font-bold text-stone-900">
                {form.direction === 'INBOUND'
                  ? 'WEIGHING LIST OF GOODS RECEIVE'
                  : 'WEIGHING LIST OF GOODS ISSUE'}
              </h2>
              <div className="text-sm text-stone-800">
                <p>
                  {report.plant.companyName} ({report.plant.companyCode})
                </p>
                <p>
                  {report.plant.locationName
                    ? `${report.plant.locationName} (${report.plant.locationCode})`
                    : report.plant.locationCode}
                </p>
                {report.plant.address && (
                  <p className="text-xs text-stone-600">{report.plant.address}</p>
                )}
              </div>
              <div className="pt-1 text-xs text-stone-700">
                <p className="font-semibold text-stone-900">
                  {REPORT_SUBTITLES[report.reportType]}
                </p>
                <p>
                  Selected Date :{' '}
                  <strong>
                    {formatReportDate(report.from)} to {formatReportDate(report.to)}
                  </strong>
                </p>
                <p>
                  Report Date : <strong>{formatReportDate(report.plant.generatedAt)}</strong>
                </p>
              </div>

              <div className="print-unbounded overflow-x-auto pt-2">
                {report.rows.length === 0 ? (
                  <table className="min-w-full border-collapse text-xs">
                    <GoodsTableHead columns={columns} />
                    <tbody>
                      <tr>
                        <td className={`${CELL} text-center`} colSpan={columns.length + 1}>
                          No data in this period.
                        </td>
                      </tr>
                    </tbody>
                  </table>
                ) : report.reportType === 'DAILY' ? (
                  <table className="min-w-full border-collapse text-xs">
                    <tbody>
                      {groupDailyRows(report.rows).map((comGroup, comIdx) => (
                        <Fragment key={comGroup.commodityCode}>
                          {comIdx > 0 && (
                            <tr className="border-0">
                              <td className="h-3 border-0 p-0" colSpan={columns.length + 1} />
                            </tr>
                          )}
                          <tr className="border-0 bg-white font-bold text-stone-900">
                            <td className="border-0 px-1 py-1.5" colSpan={columns.length + 1}>
                              Kode Komoditi : {comGroup.commodityCode}
                            </td>
                          </tr>
                          {comGroup.vendors.map((venGroup) => (
                            <Fragment key={`${comGroup.commodityCode}-${venGroup.relationCode}`}>
                              <tr className="bg-stone-50 font-semibold text-stone-800">
                                <td className={CELL} colSpan={columns.length + 1}>
                                  Relasi : {venGroup.relationCode}
                                </td>
                              </tr>
                              {venGroup.dos.map((doGroup, doIdx) => (
                                <Fragment
                                  key={`${comGroup.commodityCode}-${venGroup.relationCode}-${doGroup.doNumber}`}
                                >
                                  <tr className="bg-white font-semibold text-stone-700">
                                    <td className={CELL} colSpan={columns.length + 1}>
                                      Nomor DO : {doGroup.doNumber}
                                    </td>
                                  </tr>
                                  {doIdx === 0 && <GoodsTableHeadRows columns={columns} />}
                                  {doGroup.rows.map((row, idx) => (
                                    <tr key={row.key}>
                                      <td className={`${CELL} text-right`}>{idx + 1}</td>
                                      {columns.map((c) => (
                                        <td
                                          key={c.key}
                                          className={`${CELL} ${c.align === 'right' ? 'text-right' : ''}`}
                                        >
                                          {c.value(row)}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                  {renderSubtotalRow(
                                    `sub-do-${doGroup.doNumber}`,
                                    `Sub Total of DO/SO ${doGroup.doNumber}`,
                                    columns,
                                    doGroup.rows,
                                    true,
                                  )}
                                </Fragment>
                              ))}
                              {renderSubtotalRow(
                                `sub-ven-${comGroup.commodityCode}-${venGroup.relationCode}`,
                                `Sub Total of Vendor ${venGroup.relationCode}`,
                                columns,
                                venGroup.rows,
                                false,
                              )}
                            </Fragment>
                          ))}
                          {renderSubtotalRow(
                            `sub-com-${comGroup.commodityCode}`,
                            `Sub Total of Commodity ${comGroup.commodityCode}`,
                            columns,
                            comGroup.rows,
                            false,
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                    <tfoot>
                      {(() => {
                        const firstSumIdx = firstSummaryColumnIndex(columns)

                        return (
                          <tr className="bg-stone-100 font-bold">
                            <td className={CELL} colSpan={1 + firstSumIdx}>
                              GRAND TOTAL
                            </td>
                            {columns.slice(firstSumIdx).map((c) => (
                              <td
                                key={c.key}
                                className={`${CELL} ${c.align === 'right' ? 'text-right' : ''}`}
                              >
                                {c.total?.(report.totals) ?? ''}
                              </td>
                            ))}
                          </tr>
                        )
                      })()}
                    </tfoot>
                  </table>
                ) : (
                  <table className="min-w-full border-collapse text-xs">
                    <GoodsTableHead columns={columns} />
                    <tbody>
                      {report.rows.map((row, idx) => (
                        <tr key={row.key}>
                          <td className={`${CELL} text-right`}>{idx + 1}</td>
                          {columns.map((c) => (
                            <td
                              key={c.key}
                              className={`${CELL} ${c.align === 'right' ? 'text-right' : ''}`}
                            >
                              {c.value(row)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-stone-100 font-bold">
                        <td className={CELL}>T O T A L</td>
                        {columns.map((c) => (
                          <td
                            key={c.key}
                            className={`${CELL} ${c.align === 'right' ? 'text-right' : ''}`}
                          >
                            {c.total?.(report.totals) ?? ''}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  </table>
                )}
              </div>

              <div className="grid grid-cols-3 gap-6 pt-8 text-center text-xs text-stone-700">
                <div>
                  <p className="font-semibold">Dibuat Oleh</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
                  <p className="mt-1 font-medium text-stone-900">{report.plant.generatedBy}</p>
                </div>
                <div>
                  <p className="font-semibold">Dicek Oleh</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
                </div>
                <div>
                  <p className="font-semibold">Disetujui Oleh</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {lookupKind && (
        <GoodsLookupModal
          kind={lookupKind}
          onSelect={(value) => {
            if (lookupKind === 'transactionType') set('transactionCode', value)
            else if (lookupKind === 'transporter') set('transporterCode', value)
            else if (lookupKind === 'commodity') set('commodityCode', value)
            else if (lookupKind === 'doNumber') set('doNumber', value)
            else {
              setForm((cur) => ({
                ...cur,
                qStandardOnly: true,
                nonQStandardOnly: false,
                qStandard: value,
              }))
            }
          }}
          onClose={() => setLookupKind(null)}
        />
      )}
    </div>
  )
}

const LOOKUP_TITLE: Record<GoodsLookupKind, string> = {
  transactionType: 'Pilih Tipe Transaksi',
  transporter: 'Pilih Transporter',
  commodity: 'Pilih Commodity',
  doNumber: 'Pilih DO No.',
  qStandard: 'Pilih Q.Standard',
}

function GoodsLookupModal({
  kind,
  onSelect,
  onClose,
}: {
  kind: GoodsLookupKind
  onSelect: (value: string) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState('')

  const masterKind =
    kind === 'doNumber' ? 'contract' : kind === 'transporter' ? 'transporter' : 'commodity'

  const usesMaster = kind !== 'qStandard' && kind !== 'transactionType'

  const masterQuery = useMasterList(
    masterKind,
    {
      page: 1,
      limit: 50,
      search: search.trim() || undefined,
    },
    usesMaster,
  )

  const qStandardQuery = useQStandardOptions(search, kind === 'qStandard')

  const settingsQuery = useRegistrationSettings()

  const isLoading =
    kind === 'qStandard'
      ? qStandardQuery.isLoading
      : kind === 'transactionType'
        ? settingsQuery.isLoading
        : masterQuery.isLoading

  const wanted = search.trim().toUpperCase()

  const transactionTypes = (settingsQuery.data?.transactionTypes ?? []).filter((type) =>
    `${type.code} ${type.name}`.toUpperCase().includes(wanted),
  )

  const items: Array<{ code: string; name?: string }> =
    kind === 'qStandard'
      ? (qStandardQuery.data ?? []).map((v) => ({ code: v }))
      : kind === 'transactionType'
        ? transactionTypes
        : (masterQuery.data?.items ?? []).map((row) => {
            if (kind === 'doNumber') {
              const c = row as { doNumber: string; relationCode?: string | null }

              return {
                code: c.doNumber,
                name: c.relationCode ?? undefined,
              }
            }

            const m = row as { code: string; name?: string | null }

            return {
              code: m.code,
              name: m.name ?? undefined,
            }
          })

  return (
    <Modal title={LOOKUP_TITLE[kind]} onClose={onClose} size="md">
      <div className="space-y-3">
        <Input
          placeholder="Cari kode atau nama..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="max-h-72 overflow-y-auto rounded-lg border border-stone-200">
          {isLoading ? (
            <p className="p-4 text-center text-xs text-stone-500">Memuat data...</p>
          ) : items.length === 0 ? (
            <p className="p-4 text-center text-xs text-stone-500">Tidak ada data.</p>
          ) : (
            <ul className="divide-y divide-stone-100 text-sm">
              {items.map((item) => (
                <li key={item.code}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-stone-50"
                    onClick={() => {
                      onSelect(item.code)
                      onClose()
                    }}
                  >
                    <span className="font-medium text-stone-900">{item.code}</span>
                    {item.name && <span className="text-xs text-stone-500">{item.name}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  )
}
