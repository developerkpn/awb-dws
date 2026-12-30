import { t } from '@awb/i18n'
import { Screen } from '@awb/ui'

export default function DashboardPage() {
  return (
    <Screen title={t('common.dashboard')}>
      <p>{t('dashboard.truck_positions_queues_durations')}</p>
    </Screen>
  )
}
