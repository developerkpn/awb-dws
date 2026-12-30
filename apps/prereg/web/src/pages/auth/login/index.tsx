import { t } from '@awb/i18n'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useNavigate } from 'react-router'
import { useAuth } from '@/hooks/auth'
import { LoginForm } from './_components/LoginForm'
import { getErrorMessage } from '@/utils/errorHandler'
import type { LoginFormData } from '@/types/auth'
import { loginSchema } from './schema'
import { chooseBeforeSignIn } from '@awb/i18n/browser'
import { LanguageControl, ThemeControl } from '@awb/ui'

export default function Login() {
  const navigate = useNavigate()
  const { loginMutation } = useAuth()

  const form = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: '',
      password: '',
      rememberMe: false,
    },
  })

  const submit = async (data: LoginFormData) => {
    try {
      const response = await loginMutation.mutateAsync(data)

      navigate(response.user.role === 'ADMIN' ? '/users' : '/', { replace: true })
    } catch {
      return
    }
  }

  return (
    <div className="flex min-h-screen bg-stone-50">
      <div className="relative hidden overflow-hidden lg:flex lg:w-1/2 flex-col justify-between bg-brand-700 p-12 text-white">
        <img
          src="/auth-hero-bg.jpg"
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-linear-to-t from-black/95 via-black/45 to-black/35" />
        <div className="relative flex items-center gap-3">
          <img src="/kpn-corp.png" alt="KPN" className="h-8 brightness-0 invert" />
          <span className="border-l border-white/30 pl-3 text-sm font-semibold tracking-wide">
            {t('auth.awb_pre_registration')}
          </span>
        </div>
        <div className="relative space-y-4">
          <p className="text-xs font-semibold tracking-widest text-brand-200 uppercase">
            {t('auth.awb_dws_logistics')}
          </p>
          <h1 className="text-4xl font-bold leading-tight">
            {t('auth.automated_weighbridge_gate_access_control')}
          </h1>
          <p className="text-brand-200 leading-relaxed">
            {t('auth.manage_supplier_arrivals_digital_pre')}
          </p>
        </div>
        <p className="relative text-xs text-white/60">
          {t('auth.kpn_corp_all_rights_reserved', {
            getFullYear: new Date().getFullYear(),
          })}
        </p>
      </div>

      <div className="relative flex flex-1 flex-col items-center justify-center px-6 py-12">
        <div className="absolute right-6 top-6 flex gap-2">
          <LanguageControl showName onChoose={chooseBeforeSignIn} />
          <ThemeControl />
        </div>
        <div className="w-full max-w-sm space-y-6">
          <div className="flex items-center gap-2 lg:hidden">
            <img src="/kpn-corp.png" alt="KPN" className="h-7" />
          </div>

          <div>
            <h2 className="text-2xl font-semibold text-ink">{t('common.sign_in')}</h2>
            <p className="mt-1 text-sm text-stone-500">
              {t('auth.enter_your_credentials_to_continue')}
            </p>
          </div>

          <LoginForm
            form={form}
            error={loginMutation.error ? getErrorMessage(loginMutation.error) : undefined}
            isLoading={loginMutation.isPending}
            onSubmit={submit}
            onForgotPassword={() => navigate('/forgot-password')}
          />
        </div>
      </div>
    </div>
  )
}
