import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  TicketReprintReason,
  WeighbridgeIndicatorReading,
  WeighbridgeReleaseInput,
  WeighingCancelled,
  WeighingCorrectionData,
  WeighingFirstData,
  WeighingForm,
  WeighingQueueResult,
  WeighingSaved,
  WeighingSecondData,
  WeighingStep,
  WeighingTicket,
} from '@awb/contracts'
import { fetchApi } from '@/utils/api'
import type { WeighingQueueParams } from '@/types/weighbridge'
import { registrationKeys } from './registration'

export const weighbridgeKeys = {
  all: ['weighbridge'] as const,
  queue: (params: WeighingQueueParams) => ['weighbridge', 'queue', params] as const,
  form: (registrationId: string) => ['weighbridge', 'form', registrationId] as const,
}

/** Trucks waiting at one weighing step; refreshed often since the gate keeps adding trucks. */
export function useWeighingQueue(params: WeighingQueueParams) {
  return useQuery({
    queryKey: weighbridgeKeys.queue(params),
    queryFn: ({ signal }) => {
      const query = new URLSearchParams()

      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== '') query.set(key, String(value))
      }

      return fetchApi<WeighingQueueResult>(`/weighbridge/queue?${query.toString()}`, { signal })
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

/** Reads the settled weight of this PC's weighbridge, on demand only. */
export function useReadIndicator() {
  return useMutation({
    mutationFn: () => fetchApi<WeighbridgeIndicatorReading>('/weighbridge/indicator'),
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
    // A refused weight may have been held, which the form then shows.
    onSettled: async () => {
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

/** Cancels a truck before its second weight (admin only); the registration is cancelled and its card freed. */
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

/** Frees this PC's weighbridge from a truck that tapped in but leaves without a weight. */
export function useReleaseWeighbridge() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: WeighbridgeReleaseInput) =>
      fetchApi<{ weighbridge: string; registrationNumber: string; plateNumber: string }>(
        '/weighbridge/release',
        {
          method: 'POST',
          data,
        },
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: weighbridgeKeys.all }),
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
