import { z } from 'zod'
import en from 'zod/v4/locales/en.js'
import id from 'zod/v4/locales/id.js'
import { currentLanguage } from './index'

const messages = {
  en: en().localeError,
  id: id().localeError,
}

/** Zod's own messages ("Invalid input…") follow the current language too. */
export function translateValidation() {
  z.config({
    localeError: (issue) => messages[currentLanguage()](issue),
  })
}
