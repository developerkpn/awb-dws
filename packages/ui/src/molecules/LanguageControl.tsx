import { useId, useState } from 'react'
import CheckOutlined from '@mui/icons-material/CheckOutlined'
import TranslateOutlined from '@mui/icons-material/TranslateOutlined'
import { currentLanguage, LANGUAGES, t, type Language } from '@awb/i18n'
import { Button } from '../atoms/Button'
import '../styles/forms.css'

// Each language is written in its own words, so nobody gets stuck in one they cannot read.
const NAMES: Record<Language, string> = {
  id: 'Bahasa Indonesia',
  en: 'English',
}

interface LanguageControlProps {
  onChoose: (language: Language) => void
  /** Writes the current language next to the icon, where there is room for it. */
  showName?: boolean
}

export function LanguageControl({ onChoose, showName = false }: LanguageControlProps) {
  const name = NAMES[currentLanguage()]
  const id = useId()

  const [position, setPosition] = useState({
    top: 0,
    left: 0,
  })

  return (
    <div className="ui-theme-control">
      <Button
        variant={showName ? 'outline' : 'ghost'}
        size={showName ? 'sm' : 'icon'}
        title={t('ui.change_language')}
        aria-label={`${t('ui.change_language')}: ${name}`}
        popoverTarget={id}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()

          setPosition({
            left: Math.max(8, Math.min(rect.left, innerWidth - 200)),
            top: rect.bottom + 140 > innerHeight ? Math.max(8, rect.top - 140) : rect.bottom + 8,
          })
        }}
      >
        <TranslateOutlined />
        {showName && name}
      </Button>
      <div
        id={id}
        popover="auto"
        className="ui-theme-menu"
        style={position}
        aria-label={t('ui.language')}
      >
        <p>{t('ui.language')}</p>
        {LANGUAGES.map((language) => {
          const chosen = language === currentLanguage()

          return (
            <button
              type="button"
              key={language}
              lang={language}
              aria-pressed={chosen}
              onClick={() => {
                document.getElementById(id)?.hidePopover()

                if (!chosen) onChoose(language)
              }}
            >
              <TranslateOutlined />
              <span>{NAMES[language]}</span>
              {chosen && <CheckOutlined />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
