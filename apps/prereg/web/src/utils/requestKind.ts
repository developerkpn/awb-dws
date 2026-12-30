import { t } from '@awb/i18n'

/** "supir" or "kendaraan", for use inside a sentence. */
export const kindNoun = (kind: string) =>
  kind.toUpperCase() === 'DRIVER'
    ? t('driver_request.driver_noun')
    : t('driver_request.vehicle_noun')
