import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  WeighingFirstData,
  WeighingForm,
  WeighingQueueItem,
  WeighingSaved,
  WeighingSecondData,
  WeighingStep,
} from '@awb/contracts'
import { fetchApi } from '@/utils/api'
import { registrationKeys } from './registration'

export const weighbridgeKeys = {
  all: ['weighbridge'] as const,
  queue: (step: WeighingStep | undefined, search: string) =>
    ['weighbridge', 'queue', step ?? 'ALL', search] as const,
  form: (registrationId: string) => ['weighbridge', 'form', registrationId] as const,
}

/** Trucks waiting at the weighbridge, oldest first; refreshed often since the gate keeps adding trucks. */
export function useWeighingQueue(step: WeighingStep | undefined, search: string) {
  return useQuery({
    queryKey: weighbridgeKeys.queue(step, search),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams()

      if (step) params.set('step', step)

      if (search) params.set('search', search)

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
