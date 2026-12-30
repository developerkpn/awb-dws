import { t } from '@awb/i18n'
import { Screen } from '@awb/ui'

export default function AdminPage() {
  return (
    <Screen title={t('common.administration')}>
      <p>{t('admin.masters_roles_lane_configuration')}</p>
    </Screen>
  )
}
