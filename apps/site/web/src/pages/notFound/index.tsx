import { t } from '@awb/i18n'
import { Link } from 'react-router'
import { PageHeader } from '@/ui/Card'

export default function NotFound() {
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('not_found.page_not_found')}
        subtitle={t('not_found.this_address_does_not_exist')}
      />
      <Link to="/registrations" className="text-sm font-medium text-brand-700 hover:text-brand-800">
        {t('common.back_to_registrations')}
      </Link>
    </div>
  )
}
