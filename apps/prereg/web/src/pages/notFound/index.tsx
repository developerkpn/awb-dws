import { t } from '@awb/i18n'
import { Link } from 'react-router'
import { SearchX } from '@/ui/icons'

export default function NotFound() {
  return (
    <div className="flex min-h-64 flex-col items-center justify-center gap-4 text-center">
      <SearchX className="size-12 text-stone-300" />
      <div>
        <h1 className="text-lg font-semibold text-stone-800">{t('not_found.page_not_found')}</h1>
        <p className="mt-1 text-sm text-stone-500">{t('not_found.the_page_youre_looking')}</p>
      </div>
      <Link
        to="/"
        className="text-sm font-medium text-brand-700 hover:text-brand-800 hover:underline"
      >
        {t('common.back_to_overview')}
      </Link>
    </div>
  )
}
