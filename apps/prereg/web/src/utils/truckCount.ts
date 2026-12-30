import { t } from '@awb/i18n'

export const truckCount = (count: number) =>
  count === 1 ? t('jul.one_truck') : t('jul.truck_count', { count })
