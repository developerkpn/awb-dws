import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Language } from '@awb/i18n'
import { applyAccountLanguage, takeChosenLanguage } from '@awb/i18n/browser'
import { ApiError, fetchApi } from '@/utils/api'
import type { AuthQueryOptions, AuthResponse, LoginFormData } from '@/types/auth'

export const authKeys = {
  session: ['auth', 'session'] as const,
}

const saveLanguage = (language: Language) =>
  fetchApi<void>('/auth/language', {
    method: 'PATCH',
    data: { language },
  })

/** Saves the language on the account, then shows the console in it. */
export function useChangeLanguage() {
  return useMutation({
    mutationFn: saveLanguage,
    onSuccess: (_, language) => {
      applyAccountLanguage(language)
    },
  })
}

export function useAuth({ poll = false }: AuthQueryOptions = {}) {
  const queryClient = useQueryClient()

  const session = useQuery({
    queryKey: authKeys.session,
    queryFn: async ({ signal }) => {
      try {
        const response = await fetchApi<AuthResponse>('/auth/me', { signal })

        applyAccountLanguage(response.user.language)

        return response.user
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null

        throw error
      }
    },
    staleTime: 15_000,
    refetchInterval: poll ? 60_000 : false,
    refetchIntervalInBackground: false,
  })

  const loginMutation = useMutation({
    mutationFn: async (data: LoginFormData) => {
      const response = await fetchApi<AuthResponse>('/auth/login', {
        method: 'POST',
        data,
      })

      // A language picked on the sign-in page becomes the account's; otherwise the account decides.
      const chosen = takeChosenLanguage()

      if (chosen && chosen !== response.user.language) {
        await saveLanguage(chosen).then(
          () => (response.user.language = chosen),
          () => null,
        )
      }

      return response
    },
    onSuccess: async (response) => {
      if (applyAccountLanguage(response.user.language)) return

      await queryClient.cancelQueries()

      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      })

      queryClient.setQueryData(authKeys.session, response.user)
    },
  })

  const logoutMutation = useMutation({
    mutationFn: () => fetchApi<void>('/auth/logout', { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.cancelQueries()

      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      })

      queryClient.setQueryData(authKeys.session, null)
    },
  })

  return {
    user: session.data ?? null,
    isAuthenticated: !!session.data,
    isLoading: session.isPending,
    error: session.error,
    refresh: session.refetch,
    loginMutation,
    logoutMutation,
  }
}
