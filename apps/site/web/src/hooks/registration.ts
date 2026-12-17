import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  DoQualityList,
  LoadingNoteList,
  MasterListResult,
  RegistrationCardStatus,
  RegistrationCheckedOut,
  RegistrationCreateData,
  RegistrationCreated,
  RegistrationListResult,
  RegistrationPrefill,
  RegistrationSettings,
} from '@awb/contracts'
import { queryClient } from '@/lib/queryClient'
import { ApiError, fetchApi } from '@/utils/api'
import type { RegistrationListParams } from '@/types/registration'
import { masterKeys, useMasterList } from './master'

export const registrationKeys = {
  all: ['registration'] as const,
  list: (params: RegistrationListParams) => ['registration', 'list', params] as const,
  card: (cardNumber: string) => ['registration', 'card', cardNumber] as const,
  settings: ['registration', 'settings'] as const,
  loadingNotes: (doNumber: string) => ['registration', 'loading-notes', doNumber] as const,
  qualities: (doNumber: string) => ['registration', 'qualities', doNumber] as const,
}

export const driverPhotoUrl = (registrationId: string) =>
  `/api/registrations/${encodeURIComponent(registrationId)}/driver-photo`

function queryString(params: RegistrationListParams) {
  const search = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }

  return '?' + search.toString()
}

export function useRegistrations(params: RegistrationListParams) {
  return useQuery({
    queryKey: registrationKeys.list(params),
    queryFn: ({ signal }) =>
      fetchApi<RegistrationListResult>('/registrations' + queryString(params), { signal }),
    placeholderData: keepPreviousData,
  })
}

/** Plant settings of the registration form, such as whether it asks for a queue ticket. */
export function useRegistrationSettings() {
  return useQuery({
    queryKey: registrationKeys.settings,
    queryFn: ({ signal }) => fetchApi<RegistrationSettings>('/registrations/settings', { signal }),
    staleTime: Infinity,
  })
}

/** Which unfinished registration, if any, still holds the card. */
export function useCardStatus(cardNumber: string) {
  return useQuery({
    queryKey: registrationKeys.card(cardNumber),
    queryFn: ({ signal }) =>
      fetchApi<RegistrationCardStatus>(`/registrations/cards/${encodeURIComponent(cardNumber)}`, {
        signal,
      }),
    enabled: cardNumber.length > 0,
    staleTime: 10_000,
  })
}

/** The SAP loading notes of a DO; a failure is shown at once so the operator can type the number. */
export function useLoadingNotes(doNumber: string) {
  return useQuery({
    queryKey: registrationKeys.loadingNotes(doNumber),
    queryFn: ({ signal }) =>
      fetchApi<LoadingNoteList>(
        `/registrations/loading-notes?doNumber=${encodeURIComponent(doNumber)}`,
        {
          signal,
          timeout: 65_000,
        },
      ),
    enabled: doNumber.length > 0,
    retry: false,
  })
}

/** The QC rows a DO gets: the items on its commodity's QC list, with the DO's SAP spec. */
export function useDoQualities(doNumber: string) {
  return useQuery({
    queryKey: registrationKeys.qualities(doNumber),
    queryFn: ({ signal }) =>
      fetchApi<DoQualityList>(`/registrations/qualities?doNumber=${encodeURIComponent(doNumber)}`, {
        signal,
      }),
    enabled: doNumber.length > 0,
    staleTime: 5 * 60_000,
  })
}

export function useCreateRegistration() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: RegistrationCreateData) =>
      fetchApi<RegistrationCreated>('/registrations', {
        method: 'POST',
        data,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: registrationKeys.all,
      })
    },
  })
}

/** Form values from a code the driver brings: an upstream weighbridge ticket or a prereg truck QR. */
export function useRegistrationLookup() {
  return useMutation({
    mutationFn: (code: string) =>
      fetchApi<RegistrationPrefill>(`/registrations/lookup?code=${encodeURIComponent(code)}`, {
        timeout: 30_000,
      }),
  })
}

/** Registration out (regis keluar) of a truck waiting at regist_out. */
export function useCheckOut() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) =>
      fetchApi<RegistrationCheckedOut>(`/registrations/${encodeURIComponent(id)}/exit`, {
        method: 'POST',
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: registrationKeys.all,
      })
    },
  })
}

/** Field errors from a 422 response, keyed by form field. */
export function serverFieldErrors(error: unknown) {
  return error instanceof ApiError ? (error.details ?? {}) : {}
}

// Transaction types are a short list, so the form keeps all of them in one query.
const TRANSACTION_TYPES = { limit: 100 }

/** The transaction types with the loading-note and tanker rules the form applies. */
export function useTransactionTypes() {
  return useMasterList('transactionType', TRANSACTION_TYPES)
}

export const cachedTransactionTypes = () =>
  queryClient.getQueryData<MasterListResult<'transactionType'>>(
    masterKeys.list('transactionType', TRANSACTION_TYPES),
  )?.items
