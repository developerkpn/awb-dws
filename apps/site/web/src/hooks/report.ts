import { useQuery } from '@tanstack/react-query'
import type {
  DriverBlacklistLocationOption,
  DriverBlacklistReportQuery,
  DriverBlacklistReportResult,
  GoodsReportQuery,
  GoodsReportResult,
  La1ReportQuery,
  La1ReportResult,
  OutstandingDoLookupItem,
  OutstandingDoLookupQuery,
  OutstandingDoReportQuery,
  OutstandingDoReportResult,
  QcReportQuery,
  QcReportResult,
  WeighingListReportQuery,
  WeighingListReportResult,
} from '@awb/contracts'
import { fetchApi } from '@/utils/api'

export const reportKeys = {
  all: ['report'] as const,
  weighingList: (filter: WeighingListReportQuery) => ['report', 'weighing-list', filter] as const,
  la1: (filter: La1ReportQuery) => ['report', 'la1', filter] as const,
  goods: (filter: GoodsReportQuery) => ['report', 'goods', filter] as const,
  outstandingDo: (filter: OutstandingDoReportQuery) =>
    ['report', 'outstanding-do', filter] as const,
  outstandingDoLookup: (filter: OutstandingDoLookupQuery) =>
    ['report', 'outstanding-do', 'dos', filter] as const,
  qc: (filter: QcReportQuery) => ['report', 'qc', filter] as const,
  driverBlacklist: (filter: DriverBlacklistReportQuery) =>
    ['report', 'driver-blacklist', filter] as const,
  driverBlacklistLocations: () => ['report', 'driver-blacklist', 'locations'] as const,
  qStandards: (search: string) => ['report', 'q-standards', search] as const,
}

function queryString(filter: object) {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }

  return params.toString()
}

/** Runs only after the operator presses Show, so a filter change alone sends no request. */
export function useWeighingListReport(filter: WeighingListReportQuery | null) {
  return useQuery({
    queryKey: filter ? reportKeys.weighingList(filter) : reportKeys.all,
    queryFn: ({ signal }) =>
      fetchApi<WeighingListReportResult>(
        `/reports/weighing-list?${queryString(filter as WeighingListReportQuery)}`,
        { signal },
      ),
    enabled: filter !== null,
    retry: false,
  })
}

export function fetchFullWeighingListReport(filter: WeighingListReportQuery) {
  return fetchApi<WeighingListReportResult>(
    `/reports/weighing-list?${queryString({
      ...filter,
      page: 1,
      pageSize: 0,
    })}`,
  )
}

export function useQStandardOptions(search: string, enabled = true) {
  return useQuery({
    queryKey: reportKeys.qStandards(search),
    queryFn: ({ signal }) =>
      fetchApi<string[]>(
        `/reports/q-standards${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ''}`,
        { signal },
      ),
    enabled,
    retry: false,
  })
}

export function useLa1Report(filter: La1ReportQuery | null) {
  return useQuery({
    queryKey: filter ? reportKeys.la1(filter) : reportKeys.all,
    queryFn: ({ signal }) =>
      fetchApi<La1ReportResult>(`/reports/la1?${queryString(filter as La1ReportQuery)}`, {
        signal,
      }),
    enabled: filter !== null,
    retry: false,
  })
}

export function useGoodsReport(filter: GoodsReportQuery | null) {
  return useQuery({
    queryKey: filter ? reportKeys.goods(filter) : reportKeys.all,
    queryFn: ({ signal }) =>
      fetchApi<GoodsReportResult>(`/reports/goods?${queryString(filter as GoodsReportQuery)}`, {
        signal,
      }),
    enabled: filter !== null,
    retry: false,
  })
}

export function useOutstandingDoLookup(filter: OutstandingDoLookupQuery, enabled = true) {
  return useQuery({
    queryKey: reportKeys.outstandingDoLookup(filter),
    queryFn: ({ signal }) =>
      fetchApi<OutstandingDoLookupItem[]>(`/reports/outstanding-do/dos?${queryString(filter)}`, {
        signal,
      }),
    enabled,
    retry: false,
  })
}

export function useOutstandingDoReport(filter: OutstandingDoReportQuery | null) {
  return useQuery({
    queryKey: filter ? reportKeys.outstandingDo(filter) : reportKeys.all,
    queryFn: ({ signal }) =>
      fetchApi<OutstandingDoReportResult>(
        `/reports/outstanding-do?${queryString(filter as OutstandingDoReportQuery)}`,
        { signal },
      ),
    enabled: filter !== null,
    retry: false,
  })
}

export function useQcReport(filter: QcReportQuery | null) {
  return useQuery({
    queryKey: filter ? reportKeys.qc(filter) : reportKeys.all,
    queryFn: ({ signal }) =>
      fetchApi<QcReportResult>(`/reports/qc?${queryString(filter as QcReportQuery)}`, {
        signal,
      }),
    enabled: filter !== null,
    retry: false,
  })
}

export function useDriverBlacklistLocations() {
  return useQuery({
    queryKey: reportKeys.driverBlacklistLocations(),
    queryFn: ({ signal }) =>
      fetchApi<DriverBlacklistLocationOption[]>('/reports/driver-blacklist/locations', {
        signal,
      }),
    retry: false,
  })
}

export function useDriverBlacklistReport(filter: DriverBlacklistReportQuery | null) {
  return useQuery({
    queryKey: filter ? reportKeys.driverBlacklist(filter) : reportKeys.all,
    queryFn: ({ signal }) => {
      const f = filter as DriverBlacklistReportQuery
      const params = new URLSearchParams(queryString(f))

      if (f.useDateFilter === false) params.set('useDateFilter', 'false')

      return fetchApi<DriverBlacklistReportResult>(
        `/reports/driver-blacklist?${params.toString()}`,
        { signal },
      )
    },
    enabled: filter !== null,
    retry: false,
  })
}
