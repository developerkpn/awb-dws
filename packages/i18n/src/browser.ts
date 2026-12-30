import { DEFAULT_LANGUAGE, isLanguage, setTextSource, type Language } from './index'
import { translateValidation } from './validation'

const languageKey = 'awb-language'
const chosenKey = 'awb-language-chosen'

function read(storage: () => Storage, key: string) {
  try {
    return storage().getItem(key)
  } catch {
    return null
  }
}

function storedLanguage(): Language {
  const stored = read(() => localStorage, languageKey)

  return isLanguage(stored) ? stored : DEFAULT_LANGUAGE
}

/** Saves the language and reloads the page in it; false when this browser cannot store it. */
function reloadIn(language: Language) {
  try {
    localStorage.setItem(languageKey, language)
  } catch {
    return false
  }

  if (storedLanguage() !== language) return false

  location.reload()

  return true
}

/** Shown when the texts or the app itself cannot be loaded, so it cannot come from the database. */
function showLoadError() {
  const box = document.createElement('div')
  const message = document.createElement('p')
  const retry = document.createElement('button')

  box.setAttribute('role', 'alert')
  box.style.cssText = 'padding:4rem 1.5rem;text-align:center;font-family:sans-serif'
  message.textContent = 'Server tidak bisa dihubungi. / Unable to contact the server.'
  retry.textContent = 'Coba lagi / Try again'
  retry.style.cssText = 'margin-top:1rem;padding:0.5rem 1rem;cursor:pointer'
  retry.addEventListener('click', () => location.reload())
  box.append(message, retry)
  document.getElementById('root')?.replaceChildren(box)
}

/** Loads the texts before any page code runs, because pages read them while they are imported. */
export async function startInLanguage(startApp: () => Promise<unknown>) {
  const language = storedLanguage()

  try {
    const response = await fetch(`/api/translations/${language}`)

    if (!response.ok) throw new Error(`Texts: HTTP ${response.status}`)

    const body = (await response.json()) as { data: Record<string, string> }
    const texts = new Map(Object.entries(body.data))

    setTextSource({
      language: () => language,
      text: (key) => texts.get(key),
    })

    document.documentElement.lang = language
    translateValidation()
    await startApp()
  } catch (error) {
    console.error(error)
    showLoadError()
  }
}

/** The language picked on the sign-in page, still to be saved on the account that signs in. */
export function takeChosenLanguage(): Language | null {
  const chosen = read(() => sessionStorage, chosenKey)

  try {
    sessionStorage.removeItem(chosenKey)
  } catch {
    return null
  }

  return isLanguage(chosen) ? chosen : null
}

/** Before sign-in there is no account to save the language on. */
export function chooseBeforeSignIn(language: Language) {
  try {
    sessionStorage.setItem(chosenKey, language)
  } catch {
    return
  }

  reloadIn(language)
}

/** Shows the page in the account's language; true when the page reloads for it. */
export function applyAccountLanguage(language: Language) {
  return language !== storedLanguage() && reloadIn(language)
}
