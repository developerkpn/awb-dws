import type {
  GoodsReportRow,
  GoodsReportTotals,
  GoodsReportType,
  GoodsSortOption,
  La1ReportRow,
  La1ReportTotals,
  OutstandingDoReportRow,
  OutstandingDoReportTotals,
  OutstandingDoReportType,
  QcReportDirection,
  WeighingListReportRow,
  WeighingListReportTotals,
} from '@awb/contracts'

/** Column checkbox options on the plant Weighing List report (columns unused at K1 omitted). */
export type WeighingOptionKey =
  | 'deliveryDateTime'
  | 'doNumber'
  | 'contractNumber'
  | 'stoNumber'
  | 'poNumber'
  | 'soNumber'
  | 'oneDoSto'
  | 'commodityConversion'
  | 'otherPartyRef'
  | 'qStandard'
  | 'relation'
  | 'relationName'
  | 'estate'
  | 'licenseNumber'
  | 'driverName'
  | 'deliveryNote'
  | 'transporter'
  | 'transporterName'
  | 'gunny'
  | 'copraCount'
  | 'createdBy'
  | 'commodityName'
  | 'otherPartyQty'
  | 'grossTare'
  | 'diff'
  | 'differentHour'
  | 'sealNumber'
  | 'deduction'
  | 'changedBy'
  | 'lossKg'
  | 'loadingQty'
  | 'materialStuffing'
  | 'additionalInfo'
  | 'piSiNo'
  | 'wbCode'
  | 'doSap'
  | 'internalNo'
  | 'ticketRemark'
  | 'reportRemark'

export interface WeighingOption {
  key: WeighingOptionKey
  label: string
  defaultChecked: boolean
}

export interface WeighingColumn {
  key: string
  label: string
  group?: 'weighing'
  align?: 'right'
  visible: (selected: Set<WeighingOptionKey>) => boolean
  value: (row: WeighingListReportRow) => string
  total?: (totals: WeighingListReportTotals) => string
}

export interface WeighingFormState {
  useDateFilter: boolean
  from: string
  to: string
  timeFrom: string
  timeTo: string
  direction: 'ALL' | 'INBOUND' | 'OUTBOUND'
  plateRegion: 'ALL' | 'KALBAR' | 'NON_KALBAR'
  referenceNumber: string
  commodityCode: string
  relationCode: string
  estate: string
  doNumber: string
  contractNumber: string
  transporterCode: string
  licenseNumber: string
  plateNumber: string
  tankerNumber: string
  tankerOnly: boolean
  qStandardOnly: boolean
  qStandard: string
  nonQStandardOnly: boolean
  warehouseOnly: boolean
  includeOpen: boolean
  includeNotWeighed: boolean
}

export type WeighingGroupBy = 'NONE' | 'COMMODITY'

export type WeighingLookupKind =
  | 'commodity'
  | 'relation'
  | 'estate'
  | 'doNumber'
  | 'contractNumber'
  | 'transporter'
  | 'driver'
  | 'vehicle'
  | 'tanker'
  | 'qStandard'

export type ReportDirection = 'ALL' | 'INBOUND' | 'OUTBOUND'

export type La1OptionKey =
  | 'truckNumber'
  | 'transporterName'
  | 'weighingTime'
  | 'doNumber'
  | 'netUpToDate'
  | 'receivedUpToDate'
  | 'grossTare'

export type La1LookupKind = 'commodity' | 'relation'

export interface La1Column {
  key: string
  label: string
  group?: 'time' | 'weight'
  align?: 'right'
  visible: (selected: Set<La1OptionKey>) => boolean
  value: (row: La1ReportRow) => string
  total?: (totals: La1ReportTotals) => string
}

export type GoodsOptionKey =
  | 'doSoNumber'
  | 'contractNumber'
  | 'party'
  | 'stoNumber'
  | 'poNumber'
  | 'time'
  | 'differentHour'
  | 'sealNumber'
  | 'returnKg'
  | 'oneDoSto'
  | 'transporter'
  | 'transporterName'
  | 'relation'
  | 'relationName'
  | 'estate'
  | 'qStandard'
  | 'wbCode'
  | 'otherPartyRef'
  | 'returnPack'
  | 'otherPartyQty'
  | 'estateQuality'
  | 'deliveryDateTime'
  | 'registrationDateTime'
  | 'deduction'
  | 'createdBy'
  | 'yellowPlate'
  | 'direction'
  | 'lossKg'
  | 'grossTare'
  | 'factoryQuality'
  | 'weightDiff'
  | 'tank'
  | 'gunnyAsDeduction'
  | 'changedBy'
  | 'commodityName'
  | 'registrationInOut'
  | 'doSap'
  | 'doSapItem'
  | 'licenseNumber'
  | 'ticketRemark'
  | 'reportRemark'
  | 'additionalInfo'
  | 'loadingQty'
  | 'qualityDeductionKg'
  | 'internalNo'
  | 'driverName'
  | 'deliveryNote'
  | 'commodityConversion'
  | 'piSiNo'
  | 'materialStuffing'
  | 'showOsUntilToday'

export interface GoodsOption {
  key: GoodsOptionKey
  label: string
  defaultChecked: boolean
}

export type GoodsLookupKind =
  'transactionType' | 'transporter' | 'commodity' | 'doNumber' | 'qStandard'

export interface DailyDoGroup {
  doNumber: string
  rows: GoodsReportRow[]
}

export interface DailyVendorGroup {
  relationCode: string
  dos: DailyDoGroup[]
  rows: GoodsReportRow[]
}

export interface DailyCommodityGroup {
  commodityCode: string
  vendors: DailyVendorGroup[]
  rows: GoodsReportRow[]
}

export interface GoodsColumn {
  key: string
  label: string
  group?: 'time' | 'weight'
  align?: 'right'
  visible: (selected: Set<GoodsOptionKey>, reportType: GoodsReportType) => boolean
  value: (row: GoodsReportRow) => string
  total?: (totals: GoodsReportTotals) => string
  sumRows?: (rows: GoodsReportRow[]) => string
}

export interface GoodsFormState {
  from: string
  to: string
  timeFrom: string
  timeTo: string
  direction: 'INBOUND' | 'OUTBOUND'
  plateRegion: 'ALL' | 'KALBAR' | 'NON_KALBAR'
  reportType: GoodsReportType
  transactionCode: string
  referenceNumber: string
  transporterCode: string
  commodityCode: string
  doNumber: string
  tankCode: string
  qStandardOnly: boolean
  qStandard: string
  nonQStandardOnly: boolean
  sortBy: GoodsSortOption
  minRemainingParty: string
  includeOpen: boolean
}

export type OutstandingDoOptionKey =
  | 'returnKg'
  | 'returnPack'
  | 'lossKg'
  | 'contractNumber'
  | 'poSoNumber'
  | 'incoterm'
  | 'totalMtd'
  | 'showQtyInBaseUom'

export interface OutstandingDoColumn {
  key: string
  label: string
  align?: 'right'
  visible: (selected: Set<OutstandingDoOptionKey>) => boolean
  value: (row: OutstandingDoReportRow) => string
  total?: (totals: OutstandingDoReportTotals) => string
}

export interface OutstandingDoFormState {
  reportType: OutstandingDoReportType
  showClosedDo: boolean
  doNumberFrom: string
  doNumberTo: string
  currentDate: string
  maxRow: string
}

export type QcLookupKind = 'commodity' | 'estate' | 'relation' | 'contract'

export interface QcFormState {
  direction: QcReportDirection
  useDateFilter: boolean
  from: string
  to: string
  commodityCode: string
  estate: string
  relationCode: string
  doNumber: string
  showDoNumber: boolean
  outspecOnly: boolean
  showMill: boolean
}

export type DriverBlacklistLookupKind = 'company' | 'location'

export interface DriverBlacklistFormState {
  companyCode: string
  companyName: string
  locationCode: string
  locationName: string
  from: string
  to: string
}
