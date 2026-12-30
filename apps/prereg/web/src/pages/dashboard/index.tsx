import { formatDate, t } from '@awb/i18n'
import { Suspense, lazy } from 'react'
import { useAuth } from '@/hooks/auth'
import { PERMISSION } from '@/constant/PERMISSION'
import { hasPermission } from '@/utils/permission'

const RegistrationReport = lazy(() => import('./_components/RegistrationReport'))

export default function Dashboard() {
  const { user } = useAuth()
  const firstName = user?.name.split(' ')[0] ?? ''

  const day = formatDate(new Date(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  const canReadReport = hasPermission(user, PERMISSION.PREREG.READ)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-stone-400">{day}</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink">{t('common.overview')}</h1>
          <p className="text-sm text-stone-500">
            {t('dashboard.welcome_back_monitor_and_export', { firstName })}
          </p>
        </div>
      </div>

      {canReadReport && (
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-ink">{t('dashboard.registration_report')}</h2>
            <p className="text-sm text-stone-500">
              {t('dashboard.truck_registrations_across_jul')}
            </p>
          </div>
          <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-stone-100" />}>
            <RegistrationReport />
          </Suspense>
        </section>
      )}
    </div>
  )
}
