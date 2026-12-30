import { preregTexts } from '@awb/i18n/texts/prereg'
import { createTranslations } from '@awb/server-core'
import repository from './translation.repository'

export default createTranslations(preregTexts, repository)
