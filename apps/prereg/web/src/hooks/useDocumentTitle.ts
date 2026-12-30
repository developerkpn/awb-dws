import { t } from '@awb/i18n'
import { useEffect } from 'react'

const APP_NAME = t('common.kpn_prereg')

export function useDocumentTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME
  }, [title])
}
