import { t } from '@awb/i18n'
import { Screen } from '@awb/ui'

export default function TcsPage() {
  return (
    <Screen title={t('tcs.tcs_stations')}>
      <p>{t('tcs.inspection_sampling_lab_and_loading')}</p>
    </Screen>
  )
}
