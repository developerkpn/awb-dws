import { startInLanguage } from '@awb/i18n/browser'
import '@/styles.css'

// Pages read their texts while they are imported, so the app itself is imported after the texts.
void startInLanguage(() => import('./start'))
