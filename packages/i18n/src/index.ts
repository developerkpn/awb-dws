import type preregTexts from '../texts/prereg.json'
import type sharedTexts from '../texts/shared.json'
import type siteTexts from '../texts/site.json'

export const LANGUAGES = ['id', 'en'] as const
export type Language = (typeof LANGUAGES)[number]

/** What a person sees until they choose another language. */
export const DEFAULT_LANGUAGE: Language = 'id'

export type TextKey = keyof typeof sharedTexts | keyof typeof siteTexts | keyof typeof preregTexts
export type TextParams = Record<string, string | number | null | undefined>

/** Every text of one app, as its starting-text files hold it. */
export type StartingTexts = Record<string, Record<Language, string>>

export interface TextSource {
  language: () => Language
  text: (key: string) => string | undefined
}

let source: TextSource = {
  language: () => DEFAULT_LANGUAGE,
  text: () => undefined,
}

/** The browser and the APIs each say where their texts come from. */
export function setTextSource(next: TextSource) {
  source = next
}

export const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.some((language) => language === value)

export const currentLanguage = () => source.language()

/** The text of a key in the current language, with {name} filled in from params. */
export function t(key: TextKey, params: TextParams = {}) {
  const text = source.text(key) ?? key

  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in params ? String(params[name] ?? '') : placeholder,
  )
}

/** A date whose month is written out, in the current language. Hours stay 12:07 in both. */
export function formatDate(value: Date, options: Intl.DateTimeFormatOptions) {
  if (currentLanguage() === 'en') return new Intl.DateTimeFormat('en-GB', options).format(value)

  return new Intl.DateTimeFormat('id-ID', options)
    .format(value)
    .replace(/(\d{2})\.(\d{2})/, '$1:$2')
}
