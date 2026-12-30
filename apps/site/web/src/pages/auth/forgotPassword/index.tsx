import { t } from '@awb/i18n'
import { chooseBeforeSignIn } from '@awb/i18n/browser'
import { LanguageControl, ThemeControl } from '@awb/ui'
import { useNavigate } from 'react-router'
import { Button } from '@/ui/Button'
import { ArrowLeft, Mail } from '@/ui/icons'

export default function ForgotPassword() {
  const navigate = useNavigate()

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-stone-50 px-6 py-12">
      <div className="absolute right-6 top-6 flex gap-2">
        <LanguageControl showName onChoose={chooseBeforeSignIn} />
        <ThemeControl />
      </div>
      <div className="w-full max-w-sm space-y-6 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
          <Mail className="size-7" />
        </div>
        <div>
          <h2 className="text-2xl font-semibold text-ink">{t('auth.password_recovery')}</h2>
          <p className="mt-2 text-sm text-stone-500">
            {t('auth.self_service_password_recovery_is_not')}
          </p>
        </div>
        <Button
          variant="secondary"
          icon={<ArrowLeft className="size-4" />}
          onClick={() => navigate('/login')}
          className="w-full"
        >
          {t('auth.back_to_sign_in')}
        </Button>
      </div>
    </div>
  )
}
