import { AsyncLocalStorage } from 'node:async_hooks'
import type { RequestHandler } from 'express'
import {
  isLanguage,
  LANGUAGES,
  setTextSource,
  type Language,
  type StartingTexts,
  DEFAULT_LANGUAGE,
  t,
  type TextKey,
  type TextParams,
} from '@awb/i18n'
import { translateValidation } from '@awb/i18n/validation'

export interface TranslationRow {
  key: string
  language: string
  text: string
  defaultText: string
}

export interface TranslationStore {
  all: () => Promise<TranslationRow[]>
  add: (rows: TranslationRow[]) => Promise<unknown>
  update: (row: TranslationRow) => Promise<unknown>
}

// Callers that name no language (the Android app, other systems) keep the English messages they had.
const UNNAMED: Language = 'en'
const REFRESH_MS = 60_000

const requested = new AsyncLocalStorage<Language>()

/** Runs work in a fixed language, whatever the request asked for. */
export const inLanguage = <T>(language: Language, work: () => T) => requested.run(language, work)

/** A text that is saved for everyone to read later, so always in the default language. */
export const savedText = (key: TextKey, params?: TextParams) =>
  inLanguage(DEFAULT_LANGUAGE, () => t(key, params))

/** The web apps name their language in X-Language. Mount after the body parser. */
export const requestLanguage: RequestHandler = (req, _res, next) => {
  const language = req.get('X-Language') ?? req.query.language

  requested.run(isLanguage(language) ? language : UNNAMED, next)
}

/** The texts of an API: kept in its database, started from the files, read from memory. */
export function createTranslations(starting: StartingTexts, store: TranslationStore) {
  const fallback = (language: Language) =>
    new Map(Object.entries(starting).map(([key, texts]) => [key, texts[language]]))

  // Outside a request (background jobs) texts are in the default language.
  const current = () => requested.getStore() ?? DEFAULT_LANGUAGE

  const texts: Record<Language, Map<string, string>> = {
    id: fallback('id'),
    en: fallback('en'),
  }

  let loadedAt = 0
  let loading: Promise<void> | null = null

  async function load() {
    const rows = await store.all()

    for (const row of rows) {
      if (isLanguage(row.language) && row.key in starting)
        texts[row.language].set(row.key, row.text)
    }

    loadedAt = Date.now()
  }

  setTextSource({
    language: current,
    text: (key) => texts[current()].get(key),
  })

  translateValidation()

  return {
    /** Adds new texts and brings new wording to rows nobody edited; edited rows keep their text. */
    async sync() {
      const saved = new Map((await store.all()).map((row) => [`${row.language}:${row.key}`, row]))
      const added: TranslationRow[] = []

      for (const [key, wording] of Object.entries(starting)) {
        for (const language of LANGUAGES) {
          const text = wording[language]
          const row = saved.get(`${language}:${key}`)

          if (!row) {
            added.push({
              key,
              language,
              text,
              defaultText: text,
            })
          } else if (row.defaultText !== text) {
            await store.update({
              ...row,
              text: row.text === row.defaultText ? text : row.text,
              defaultText: text,
            })
          }
        }
      }

      if (added.length) await store.add(added)

      await load()
    },
    /** Every text of one language; changes made in the database show within a minute. */
    async of(language: Language) {
      if (Date.now() - loadedAt > REFRESH_MS) {
        loading ??= load().finally(() => {
          loading = null
        })

        await loading.catch((error: unknown) => console.error('translations not refreshed', error))
      }

      return Object.fromEntries(texts[language])
    },
  }
}
