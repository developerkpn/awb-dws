import { siteTexts } from '@awb/i18n/texts/site'
import { createTranslations } from '@awb/server-core'
import repository from './translation.repository'

export default createTranslations(siteTexts, repository)
