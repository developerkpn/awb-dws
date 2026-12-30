import { t } from '@awb/i18n'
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
    label: t('report.do_so_no'),
    defaultChecked: true,
  },
  {
    key: 'contractNumber',
    label: t('report.contract_no'),
    defaultChecked: false,
  },
  {
    key: 'party',
    label: t('report.party'),
    defaultChecked: true,
  },
  {
    key: 'stoNumber',
    label: t('common.sto_no'),
    defaultChecked: false,
  },
  {
    key: 'poNumber',
    label: t('report.po_no'),
    defaultChecked: false,
  },
  {
    key: 'time',
    label: t('report.time'),
    defaultChecked: true,
  },
  {
    key: 'differentHour',
    label: t('report.time_difference'),
    defaultChecked: false,
  },
  {
    key: 'sealNumber',
    label: t('common.seal'),
    defaultChecked: false,
  },
  {
    key: 'returnKg',
    label: t('report.return_in_kg'),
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
    label: t('report.estate'),
    defaultChecked: false,
  },
  {
    key: 'qStandard',
    label: 'Q.Standard',
    defaultChecked: false,
  },
  {
    key: 'wbCode',
    label: t('common.wb_code'),
    defaultChecked: false,
  },
  {
    key: 'otherPartyRef',
    label: t('report.other_party_ref'),
    defaultChecked: false,
  },
  {
    key: 'returnPack',
    label: t('report.return_in_pack'),
    defaultChecked: false,
  },

  {
    key: 'otherPartyQty',
    label: t('report.other_party_quantity_estate_qty'),
    defaultChecked: false,
  },
  {
    key: 'estateQuality',
    label: t('report.estate_quality'),
    defaultChecked: false,
  },
  {
    key: 'deliveryDateTime',
    label: t('common.delivery_date_time'),
    defaultChecked: true,
  },
  {
    key: 'registrationDateTime',
    label: t('report.registration_date_time'),
    defaultChecked: false,
  },
  {
    key: 'deduction',
    label: t('report.show_deductions'),
    defaultChecked: false,
  },
  {
    key: 'createdBy',
    label: t('common.create_by'),
    defaultChecked: false,
  },
  {
    key: 'yellowPlate',
    label: t('report.yellow_plate'),
    defaultChecked: false,
  },
  {
    key: 'direction',
    label: t('report.outbound_inbound'),
    defaultChecked: false,
  },
  {
    key: 'lossKg',
    label: t('common.loss_in_kg'),
    defaultChecked: false,
  },

  {
    key: 'grossTare',
    label: t('common.gross_tare'),
    defaultChecked: true,
  },
  {
    key: 'factoryQuality',
    label: t('report.factory_quality'),
    defaultChecked: false,
  },
  {
    key: 'weightDiff',
    label: t('report.weight_difference'),
    defaultChecked: false,
  },
  {
    key: 'tank',
    label: t('report.tank'),
    defaultChecked: false,
  },
  {
    key: 'gunnyAsDeduction',
    label: t('report.show_gunny_as_deduction'),
    defaultChecked: false,
  },
  {
    key: 'changedBy',
    label: t('common.change_by'),
    defaultChecked: false,
  },
  {
    key: 'commodityName',
    label: t('common.commodity_name'),
    defaultChecked: false,
  },
  {
    key: 'registrationInOut',
    label: t('report.registration_in_out'),
    defaultChecked: false,
  },
  {
    key: 'doSap',
    label: t('common.sap_do'),
    defaultChecked: true,
  },
  {
    key: 'doSapItem',
    label: t('report.sap_do_item'),
    defaultChecked: true,
  },

  {
    key: 'licenseNumber',
    label: t('common.driver_licence_no_2'),
    defaultChecked: true,
  },
  {
    key: 'ticketRemark',
    label: t('common.remark_for_ticket'),
    defaultChecked: false,
  },
  {
    key: 'reportRemark',
    label: t('common.remark_for_report'),
    defaultChecked: false,
  },
  {
    key: 'additionalInfo',
    label: t('common.additional_info_2'),
    defaultChecked: false,
  },
  {
    key: 'loadingQty',
    label: t('common.loading_quantity'),
    defaultChecked: false,
  },
  {
    key: 'qualityDeductionKg',
    label: t('report.quality_deduction_kg'),
    defaultChecked: false,
  },
  {
    key: 'internalNo',
    label: t('common.internal_no'),
    defaultChecked: false,
  },

  {
    key: 'driverName',
    label: t('common.driver_name'),
    defaultChecked: true,
  },
  {
    key: 'deliveryNote',
    label: t('common.delivery_note_2'),
    defaultChecked: true,
  },
  {
    key: 'commodityConversion',
    label: t('common.commodity_conversion'),
    defaultChecked: false,
  },
  {
    key: 'piSiNo',
    label: t('common.pi_si_no'),
    defaultChecked: false,
  },
  {
    key: 'materialStuffing',
    label: t('common.material_stuffing'),
    defaultChecked: false,
  },
  {
    key: 'showOsUntilToday',
    label: t('report.show_os_until_today'),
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
      label: direction === 'INBOUND' ? t('common.receive_date') : t('common.issue_date'),
      visible: () => true,
      value: (r) => formatReportDate(r.reportDate),
    },
    {
      key: 'deliveryDateTime',
      label: t('common.vendor_delivery_date'),
      visible: has('deliveryDateTime'),
      value: (r) => (r.vendorSentAt ? formatReportDate(r.vendorSentAt) : ''),
    },
    {
      key: 'time',
      label: t('common.1st_time'),
      group: 'time',
      visible: has('time'),
      value: (r) => formatReportTime(r.firstWeighedAt),
    },
    {
      key: 'time2',
      label: t('common.2nd_time'),
      group: 'time',
      visible: has('time'),
      value: (r) => formatReportTime(r.secondWeighedAt),
    },
    {
      key: 'differentHour',
      label: t('report.time_difference'),
      visible: has('differentHour'),
      value: (r) => r.differentHour ?? '',
    },
    {
      key: 'registrationDateTime',
      label: t('report.registration_date_time'),
      visible: has('registrationDateTime'),
      value: (r) =>
        r.registeredAt
          ? `${formatReportDate(r.registeredAt)} ${formatReportTime(r.registeredAt)}`
          : '',
    },
    {
      key: 'registrationInOut',
      label: t('report.registration_in_out'),
      visible: has('registrationInOut'),
      value: (r) =>
        r.registeredAt
          ? `${formatReportTime(r.registeredAt)} - ${formatReportTime(r.checkedOutAt)}`
          : '',
    },
    {
      key: 'referenceNumber',
      label: t('common.ref_no'),
      visible: () => true,
      value: (r) => r.referenceNumber,
    },
    {
      key: 'transactionCode',
      label: t('report.tx'),
      visible: () => true,
      value: (r) => r.transactionCode,
    },
    {
      key: 'direction',
      label: t('report.outbound_inbound'),
      visible: has('direction'),
      value: (r) =>
        r.direction === 'I' ? t('report.inbound') : r.direction === 'O' ? t('report.outbound') : '',
    },
    {
      key: 'commodityCode',
      label: t('common.commodity_2'),
      visible: () => true,
      value: (r) => r.commodityCode ?? '',
    },
    {
      key: 'commodityName',
      label: t('common.commodity_name'),
      visible: has('commodityName'),
      value: (r) => r.commodityName ?? '',
    },
    {
      key: 'driverName',
      label: t('common.driver_name'),
      visible: has('driverName'),
      value: (r) => r.driverName ?? '',
    },
    {
      key: 'licenseNumber',
      label: t('common.driver_licence_no'),
      visible: has('licenseNumber'),
      value: (r) => r.licenseNumber ?? '',
    },
    {
      key: 'relationCode',
      label: t('report.relation_code'),
      visible: has('relation'),
      value: (r) => r.relationCode ?? '',
    },
    {
      key: 'relationName',
      label: t('common.relation_name'),
      visible: has('relationName'),
      value: (r) => r.relationName ?? '',
    },
    {
      key: 'estate',
      label: t('report.estate'),
      visible: has('estate'),
      value: (r) => r.estate ?? '',
    },
    {
      key: 'doNumber',
      label: t('common.do_number'),
      visible: has('doSoNumber'),
      value: (r) => r.doNumber,
    },
    {
      key: 'contractNumber',
      label: t('report.contract_no'),
      visible: has('contractNumber'),
      value: (r) => r.contractNumber ?? '',
    },
    {
      key: 'stoNumber',
      label: t('common.sto_no'),
      visible: has('stoNumber'),
      value: (r) => r.stoNumber ?? '',
    },
    {
      key: 'poNumber',
      label: t('report.po_no'),
      visible: has('poNumber'),
      value: (r) => r.poNumber ?? '',
    },
    {
      key: 'piNumber',
      label: t('common.pi_si_no'),
      visible: has('piSiNo'),
      value: (r) => r.piNumber ?? '',
    },
    {
      key: 'doSapNumber',
      label: t('common.sap_do'),
      visible: has('doSap'),
      value: (r) => r.doSapNumber ?? '',
    },
    {
      key: 'doSapItem',
      label: t('report.sap_do_material'),
      visible: has('doSapItem'),
      value: (r) => r.doSapItem ?? '',
    },
    {
      key: 'deliveryNote',
      label: t('common.delivery_note_2'),
      visible: has('deliveryNote'),
      value: (r) => r.deliveryNote ?? '',
    },
    {
      key: 'internalNumber',
      label: t('common.internal_no'),
      visible: has('internalNo'),
      value: (r) => r.internalNumber ?? '',
    },
    {
      key: 'wbCode',
      label: t('common.wb_code'),
      visible: has('wbCode'),
      value: (r) => r.wbCode ?? '',
    },
    {
      key: 'tank',
      label: t('report.tank'),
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
      label: t('common.transporter_2'),
      visible: has('transporter'),
      value: (r) => r.transporterCode ?? '',
    },
    {
      key: 'transporterName',
      label: t('common.transporter_name'),
      visible: has('transporterName'),
      value: (r) => r.transporterName ?? '',
    },
    {
      key: 'plateNumber',
      label: t('common.truck_number'),
      visible: () => true,
      value: (r) => r.plateNumber,
    },
    {
      key: 'yellowPlate',
      label: t('report.yellow_plate'),
      visible: has('yellowPlate'),
      value: (r) => (r.yellowPlate ? 'Y' : ''),
    },
    {
      key: 'partyKg',
      label: t('report.party'),
      align: 'right',
      visible: has('party'),
      value: (r) => formatKg(r.partyKg),
    },
    {
      key: 'weightedInKg',
      label: t('report.weighted_in'),
      align: 'right',
      visible: (s, t) =>
        (s.has('party') || s.has('showOsUntilToday')) && (t === 'DAILY' || t === 'DO_DETAILS'),
      value: (r) => formatKg(r.weightedInKg),
    },
    {
      key: 'otherPartyRef',
      label: t('report.other_party_ref'),
      visible: has('otherPartyRef'),
      value: (r) => r.otherPartyReference ?? '',
    },
    {
      key: 'otherPartyNetKg',
      label: t('report.estate_qty'),
      align: 'right',
      visible: has('otherPartyQty'),
      value: (r) => formatKg(r.otherPartyNetKg),
      total: (t) => formatKg(t.otherPartyNetKg),
      sumRows: (rows) => sumField(rows, (r) => r.otherPartyNetKg),
    },
    {
      key: 'factoryGrossKg',
      label: t('report.gross'),
      group: 'weight',
      align: 'right',
      visible: has('grossTare'),
      value: (r) => formatKg(r.factoryGrossKg),
      total: (t) => formatKg(t.factoryGrossKg),
      sumRows: (rows) => sumField(rows, (r) => r.factoryGrossKg),
    },
    {
      key: 'factoryTareKg',
      label: t('common.tare'),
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
      label: t('report.sub'),
      group: 'pabrik',
      align: 'right',
      visible: (s, t) => (s.has('party') || s.has('showOsUntilToday')) && t === 'DAILY',
      value: (r) => formatKg(r.subTotalKg),
    },
    {
      key: 'uTodayKg',
      label: t('report.u_today'),
      group: 'pabrik',
      align: 'right',
      visible: (s, t) =>
        (s.has('party') || s.has('showOsUntilToday')) && (t === 'DAILY' || t === 'DO_DETAILS'),
      value: (r) => formatKg(r.uTodayKg),
    },
    {
      key: 'outstandingKg',
      label: t('report.outstanding'),
      group: 'pabrik',
      align: 'right',
      visible: (s, t) =>
        (s.has('party') || s.has('showOsUntilToday')) && (t === 'DAILY' || t === 'DO_DETAILS'),
      value: (r) => formatKg(r.outstandingKg),
    },
    {
      key: 'deductionKg',
      label: t('common.deduction_2'),
      align: 'right',
      visible: has('deduction'),
      value: (r) => formatKg(r.deductionKg),
      total: (t) => formatKg(t.deductionKg),
      sumRows: (rows) => sumField(rows, (r) => r.deductionKg),
    },
    {
      key: 'gunnyAsDeductionKg',
      label: t('report.gunny_as_deduction'),
      align: 'right',
      visible: has('gunnyAsDeduction'),
      value: (r) => formatKg(r.gunnyAsDeductionKg),
      sumRows: (rows) => sumField(rows, (r) => r.gunnyAsDeductionKg),
    },
    {
      key: 'qualityDeductionKg',
      label: t('report.quality_deduction_kg'),
      align: 'right',
      visible: has('qualityDeductionKg'),
      value: (r) => formatKg(r.qualityDeductionKg),
      sumRows: (rows) => sumField(rows, (r) => r.qualityDeductionKg),
    },
    {
      key: 'diffKg',
      label: t('report.weight_difference'),
      align: 'right',
      visible: has('weightDiff'),
      value: (r) => formatKg(r.diffKg),
      total: (t) => formatKg(t.diffKg),
      sumRows: (rows) => sumField(rows, (r) => r.diffKg),
    },
    {
      key: 'returnKg',
      label: t('report.return_in_kg'),
      align: 'right',
      visible: has('returnKg'),
      value: (r) => formatKg(r.returnKg),
      total: (t) => formatKg(t.returnKg),
      sumRows: (rows) => sumField(rows, (r) => r.returnKg),
    },
    {
      key: 'returnPack',
      label: t('report.return_in_pack'),
      align: 'right',
      visible: has('returnPack'),
      value: (r) => formatKg(r.returnPack),
      total: (t) => formatKg(t.returnPack),
      sumRows: (rows) => sumField(rows, (r) => r.returnPack),
    },
    {
      key: 'lossKg',
      label: t('common.loss_in_kg'),
      align: 'right',
      visible: has('lossKg'),
      value: (r) => formatKg(r.lossKg),
      total: (t) => formatKg(t.lossKg),
      sumRows: (rows) => sumField(rows, (r) => r.lossKg),
    },
    {
      key: 'estateQuality',
      label: t('report.estate_quality'),
      visible: has('estateQuality'),
      value: (r) => r.estateQuality ?? '',
    },
    {
      key: 'factoryQuality',
      label: t('report.factory_quality'),
      visible: has('factoryQuality'),
      value: (r) => r.factoryQuality ?? '',
    },
    {
      key: 'loadingQuantityKg',
      label: t('common.loading_quantity'),
      align: 'right',
      visible: has('loadingQty'),
      value: (r) => formatKg(r.loadingQuantityKg),
    },
    {
      key: 'conversion',
      label: t('common.commodity_conversion'),
      align: 'right',
      visible: has('commodityConversion'),
      value: (r) => {
        const f = formatKg(r.conversionNetKg)

        return f ? (r.conversionUnit ? `${f} ${r.conversionUnit}` : f) : ''
      },
    },
    {
      key: 'materialStuffingKg',
      label: t('common.material_stuffing'),
      align: 'right',
      visible: has('materialStuffing'),
      value: (r) => formatKg(r.materialStuffingKg),
    },
    {
      key: 'sealNumber',
      label: t('common.seal'),
      visible: has('sealNumber'),
      value: (r) => r.sealNumber ?? '',
    },
    {
      key: 'ticketRemark',
      label: t('report.ticket_remark'),
      visible: has('ticketRemark'),
      value: (r) => r.ticketRemark ?? '',
    },
    {
      key: 'reportRemark',
      label: t('report.report_remark'),
      visible: has('reportRemark'),
      value: (r) => r.reportRemark ?? '',
    },
    {
      key: 'additionalInfo',
      label: t('common.additional_info_2'),
      visible: has('additionalInfo'),
      value: (r) => r.additionalInfo ?? '',
    },
    {
      key: 'createdByName',
      label: t('common.create_by'),
      visible: has('createdBy'),
      value: (r) => r.createdByName ?? '',
    },
    {
      key: 'changedByName',
      label: t('common.change_by'),
      visible: has('changedBy'),
      value: (r) => r.changedByName ?? '',
    },
  ]
}

const REPORT_SUBTITLES: Record<GoodsReportType, string> = {
  DAILY: t('report.daily_report'),
  CUMULATIVE_DAILY: t('report.cumulative_daily_report'),
  CUMULATIVE_MONTHLY: t('report.cumulative_monthly_report'),
  DO_DETAILS: t('report.do_details'),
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
  const header = [t('report.no'), ...columns.map((c) => c.label)]

  if (reportType !== 'DAILY') {
    return [
      header,
      ...rows.map((row, idx) => [String(idx + 1), ...columns.map((c) => c.value(row))]),
      ['T O T A L', ...columns.map((c) => c.total?.(totals) ?? '')],
    ]
  }

  const lines: string[][] = [header]

  for (const comGroup of groupDailyRows(rows)) {
    lines.push([t('report.commodity_code', { commodityCode: comGroup.commodityCode })])

    for (const venGroup of comGroup.vendors) {
      lines.push([t('report.relation', { relationCode: venGroup.relationCode })])

      for (const doGroup of venGroup.dos) {
        lines.push([t('report.do_number_with_do_number', { doNumber: doGroup.doNumber })])

        for (let idx = 0; idx < doGroup.rows.length; idx++) {
          const row = doGroup.rows[idx]!

          lines.push([String(idx + 1), ...columns.map((c) => c.value(row))])
        }

        lines.push(
          buildGoodsCsvSubtotalRow(
            t('report.sub_total_of_do_so', { doNumber: doGroup.doNumber }),
            columns,
            doGroup.rows,
            true,
          ),
        )
      }

      lines.push(
        buildGoodsCsvSubtotalRow(
          t('report.sub_total_of_vendor', { relationCode: venGroup.relationCode }),
          columns,
          venGroup.rows,
          false,
        ),
      )
    }

    lines.push(
      buildGoodsCsvSubtotalRow(
        t('report.sub_total_of_commodity', { commodityCode: comGroup.commodityCode }),
        columns,
        comGroup.rows,
        false,
      ),
    )
  }

  lines.push([t('report.grand_total'), '', ...columns.slice(1).map((c) => c.total?.(totals) ?? '')])

  return lines
}

function GoodsTableHeadRows({ columns }: { columns: GoodsColumn[] }) {
  const hasTimeGroup = columns.some((c) => c.group === 'time')
  const hasPabrikGroup = columns.some((c) => c.group === 'weight' || c.group === 'pabrik')

  if (!hasTimeGroup && !hasPabrikGroup) {
    return (
      <tr className="bg-stone-100 text-center font-semibold">
        <th className={CELL}>{t('report.no')}</th>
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
        {t('report.no')}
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
            {t('report.weighing_in_out')}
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
      {t('report.no')}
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
          {t('report.weighing_in_out')}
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
          {t('report.factory')}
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
              {t('report.weight')}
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

    if (!form.from || !form.to) return setFormError(t('report.enter_the_start_and_end'))

    if (form.to < form.from) return setFormError(t('report.the_end_date_must_be'))

    if (!isWithinOneMonthRange(form.from, form.to))
      return setFormError(t('report.the_date_range_cannot_exceed'))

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
            title={t('common.goods_receive_issue')}
            subtitle={t('report.wb_system_goods_report_daily')}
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
              <p className="text-xs font-medium text-stone-600">{t('report.transaction')}</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['INBOUND', t('report.goods_receive')],
                    ['OUTBOUND', t('report.goods_issue')],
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
              <p className="text-xs font-medium text-stone-600">{t('report.kb_non_kb')}</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['ALL', t('common.all')],
                    ['KALBAR', 'KB'],
                    ['NON_KALBAR', t('report.non_kb')],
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
              <p className="text-xs font-medium text-stone-600">{t('report.report_name')}</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['DAILY', t('report.daily_report_2')],
                    ['CUMULATIVE_DAILY', t('report.cumulative_daily')],
                    ['CUMULATIVE_MONTHLY', t('report.cumulative_monthly')],
                    ['DO_DETAILS', t('report.do_details_2')],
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
            <Field label={t('report.date')} required>
              <Input type="date" value={form.from} onChange={(e) => set('from', e.target.value)} />
            </Field>
            <Field label={t('report.time')}>
              <Input
                type="time"
                value={form.timeFrom}
                onChange={(e) => set('timeFrom', e.target.value)}
              />
            </Field>
            <Field label={t('report.to')} required hint={t('report.up_to_1_month')}>
              <Input type="date" value={form.to} onChange={(e) => set('to', e.target.value)} />
            </Field>
            <Field label={t('report.time')}>
              <Input
                type="time"
                value={form.timeTo}
                onChange={(e) => set('timeTo', e.target.value)}
              />
            </Field>

            <Field label={t('report.transaction_type')}>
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
            <Field label={t('report.ref_no')}>
              <Input
                placeholder="EUK1..."
                value={form.referenceNumber}
                onChange={(e) => set('referenceNumber', e.target.value)}
              />
            </Field>
            <Field label={t('common.transporter')}>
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
            <Field label={t('report.commodity')}>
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

            <Field label={t('report.do_no')}>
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
            <Field label={t('report.tank')}>
              <Input value={form.tankCode} onChange={(e) => set('tankCode', e.target.value)} />
            </Field>
            <Field label="Q.Standard">
              <div className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  aria-label={t('report.filter_q_standard')}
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
                  placeholder={t('report.q_standard_value')}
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
                {t('report.non_q_standard')}
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-stone-200 bg-stone-50/50 p-4">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-stone-600">{t('report.sort_by')}</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    ['DO_NUMBER', t('common.do_no')],
                    ['CONTRACT', t('report.contract')],
                    ['RELATION', t('common.relation')],
                    ['ESTATE', t('common.estate_2')],
                    ['TANK', t('report.tank')],
                    ['PO_NUMBER', t('common.po_no')],
                    ['COMMODITY', t('common.commodity_2')],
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
                {t('report.minimum_remaining_party')}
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
              {t('report.check_uncheck_all_of', {
                count: visible.length,
                count2: GOODS_OPTIONS.length,
              })}
            </label>
            <Button type="submit" isLoading={query.isFetching}>
              {t('report.process_2')}
            </Button>
          </div>

          <details open>
            <summary className="cursor-pointer text-sm font-medium text-stone-700">
              {t('report.columns_shown')}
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
              {t('report.include_trucks_not_weighed_out')}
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
                {t('report.change_filter')}
              </Button>
              <p className="text-xs text-stone-600">
                <strong className="text-stone-900">
                  {form.direction === 'INBOUND'
                    ? t('report.goods_receive')
                    : t('report.goods_issue')}
                </strong>{' '}
                · {formatReportDate(applied?.from)} s/d {formatReportDate(applied?.to)}
                {report && (
                  <>
                    {' '}
                    ·{' '}
                    <strong className="text-stone-900">
                      {t('report.records', { rowCount: report.totals.rowCount })}
                    </strong>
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
                {t('report.export_csv')}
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
                      ? t('report.weighing_list_of_goods_receive')
                      : t('report.weighing_list_of_goods_issue'),
                    reportRef.current,
                  )
                }
              >
                {t('report.export_html')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<Print />}
                disabled={!report}
                onClick={() => window.print()}
              >
                {t('common.print')}
              </Button>
            </div>
          </div>

          {query.isPending && <LoadingState message={t('report.loading_the_goods_report')} />}

          {query.isError && (
            <ErrorState
              message={getErrorMessage(query.error, t('report.unable_to_load_the_report'))}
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
                  ? t('report.weighing_list_of_goods_receive')
                  : t('report.weighing_list_of_goods_issue')}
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
                  {t('report.selected_date')}{' '}
                  <strong>
                    {t('report.to_with_from_and_to', {
                      from: formatReportDate(report.from),
                      to: formatReportDate(report.to),
                    })}
                  </strong>
                </p>
                <p>
                  {t('report.report_date')}{' '}
                  <strong>{formatReportDate(report.plant.generatedAt)}</strong>
                </p>
              </div>

              <div className="print-unbounded overflow-x-auto pt-2">
                {report.rows.length === 0 ? (
                  <table className="min-w-full border-collapse text-xs">
                    <GoodsTableHead columns={columns} />
                    <tbody>
                      <tr>
                        <td className={`${CELL} text-center`} colSpan={columns.length + 1}>
                          {t('report.no_data_in_this_period')}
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
                              {t('report.commodity_code', {
                                commodityCode: comGroup.commodityCode,
                              })}
                            </td>
                          </tr>
                          {comGroup.vendors.map((venGroup) => (
                            <Fragment key={`${comGroup.commodityCode}-${venGroup.relationCode}`}>
                              <tr className="bg-stone-50 font-semibold text-stone-800">
                                <td className={CELL} colSpan={columns.length + 1}>
                                  {t('report.relation', { relationCode: venGroup.relationCode })}
                                </td>
                              </tr>
                              {venGroup.dos.map((doGroup, doIdx) => (
                                <Fragment
                                  key={`${comGroup.commodityCode}-${venGroup.relationCode}-${doGroup.doNumber}`}
                                >
                                  <tr className="bg-white font-semibold text-stone-700">
                                    <td className={CELL} colSpan={columns.length + 1}>
                                      {t('report.do_number_with_do_number', {
                                        doNumber: doGroup.doNumber,
                                      })}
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
                                    t('report.sub_total_of_do_so', { doNumber: doGroup.doNumber }),
                                    columns,
                                    doGroup.rows,
                                    true,
                                  )}
                                </Fragment>
                              ))}
                              {renderSubtotalRow(
                                `sub-ven-${comGroup.commodityCode}-${venGroup.relationCode}`,
                                t('report.sub_total_of_vendor', {
                                  relationCode: venGroup.relationCode,
                                }),
                                columns,
                                venGroup.rows,
                                false,
                              )}
                            </Fragment>
                          ))}
                          {renderSubtotalRow(
                            `sub-com-${comGroup.commodityCode}`,
                            t('report.sub_total_of_commodity', {
                              commodityCode: comGroup.commodityCode,
                            }),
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
                              {t('report.grand_total')}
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
                  <p className="font-semibold">{t('report.prepared_by')}</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
                  <p className="mt-1 font-medium text-stone-900">{report.plant.generatedBy}</p>
                </div>
                <div>
                  <p className="font-semibold">{t('report.checked_by')}</p>
                  <div className="mx-auto mt-14 w-44 border-b border-stone-400" />
                </div>
                <div>
                  <p className="font-semibold">{t('report.approved_by')}</p>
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
  transactionType: t('report.choose_transaction_type'),
  transporter: t('report.choose_transporter'),
  commodity: t('report.choose_commodity'),
  doNumber: t('report.choose_do_no'),
  qStandard: t('report.choose_q_standard'),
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
          placeholder={t('report.search_code_or_name')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="max-h-72 overflow-y-auto rounded-lg border border-stone-200">
          {isLoading ? (
            <p className="p-4 text-center text-xs text-stone-500">{t('report.loading_data')}</p>
          ) : items.length === 0 ? (
            <p className="p-4 text-center text-xs text-stone-500">{t('report.no_data')}</p>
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
