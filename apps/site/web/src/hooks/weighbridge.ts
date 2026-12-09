import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  TicketReprintReason,
  WeighingCancelled,
  WeighingCorrectionData,
  WeighingFirstData,
  WeighingForm,
  WeighingQueueItem,
  WeighingSaved,
  WeighingSecondData,
  WeighingStep,
  WeighingTicket,
} from '@awb/contracts'
import { fetchApi } from '@/utils/api'
import { registrationKeys } from './registration'

export const weighbridgeKeys = {
  all: ['weighbridge'] as const,
  queue: (step: WeighingStep | undefined, search: string, from: string, to: string) =>
    ['weighbridge', 'queue', step ?? 'ALL', search, from, to] as const,
  form: (registrationId: string) => ['weighbridge', 'form', registrationId] as const,
}

/** Trucks waiting at the weighbridge, oldest first; refreshed often since the gate keeps adding trucks. */
export function useWeighingQueue(
  step: WeighingStep | undefined,
  search: string,
  from = '',
  to = '',
) {
  return useQuery({
    queryKey: weighbridgeKeys.queue(step, search, from, to),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams()

      if (step) params.set('step', step)

      if (search) params.set('search', search)

      if (from) params.set('from', from)

      if (to) params.set('to', to)

      return fetchApi<WeighingQueueItem[]>(`/weighbridge/queue?${params.toString()}`, { signal })
    },
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  })
}

export function useWeighingForm(registrationId: string) {
  return useQuery({
    queryKey: weighbridgeKeys.form(registrationId),
    queryFn: ({ signal }) =>
      fetchApi<WeighingForm>(`/weighbridge/${encodeURIComponent(registrationId)}`, { signal }),
    retry: false,
  })
}

export function useSaveWeight(registrationId: string, step: WeighingStep) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: WeighingFirstData | WeighingSecondData) =>
      fetchApi<WeighingSaved>(
        `/weighbridge/${encodeURIComponent(registrationId)}/${step === 'FIRST' ? 'first' : 'second'}`,
        {
          method: 'POST',
          data,
        },
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: weighbridgeKeys.all }),
        queryClient.invalidateQueries({ queryKey: registrationKeys.all }),
      ])
    },
  })
}

export const ticketKeys = {
  ticket: (registrationId: string) => ['weighbridge', 'ticket', registrationId] as const,
}

export function useWeighingTicket(registrationId: string) {
  return useQuery({
    queryKey: ticketKeys.ticket(registrationId),
    queryFn: ({ signal }) =>
      fetchApi<WeighingTicket>(`/weighbridge/${encodeURIComponent(registrationId)}/ticket`, {
        signal,
      }),
    retry: false,
  })
}

/** Records one printed copy and returns the ticket numbered with it; copies after the first need a reason. */
export function usePrintTicket(registrationId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (reason?: TicketReprintReason) =>
      fetchApi<WeighingTicket>(`/weighbridge/${encodeURIComponent(registrationId)}/ticket/print`, {
        method: 'POST',
        data: reason ? { reason } : {},
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ticketKeys.ticket(registrationId),
      })
    },
  })
}

/** Cancels a truck between its two weights; the registration is cancelled and its card freed. */
export function useCancelWeighing(registrationId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (reason: string) =>
      fetchApi<WeighingCancelled>(`/weighbridge/${encodeURIComponent(registrationId)}/cancel`, {
        method: 'POST',
        data: { reason },
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: weighbridgeKeys.all }),
        queryClient.invalidateQueries({ queryKey: registrationKeys.all }),
      ])
    },
  })
}

/** Corrects the header after the second weight; returns the ticket as it is now. */
export function useCorrectWeighing(registrationId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: WeighingCorrectionData) =>
      fetchApi<WeighingTicket>(`/weighbridge/${encodeURIComponent(registrationId)}/correction`, {
        method: 'PUT',
        data,
      }),
    onSuccess: (ticket) => {
      queryClient.setQueryData(ticketKeys.ticket(registrationId), ticket)
    },
  })
}
