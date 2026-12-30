import { t } from '@awb/i18n'
import { Navigate, useNavigate } from 'react-router'
import { Button, PageHeader } from '@awb/ui'
import { useAuth } from '@/hooks/auth'
import { hasPermission } from '@/utils/permission'
import { isStaff } from '@/utils/role'
import { Plus } from '@/ui/icons'
import JulTable from '../_components/JulTable'

export default function ListJul() {
  const navigate = useNavigate()
  const { user } = useAuth()

  if (isStaff(user)) return <Navigate to="/registrations?type=jul" replace />

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('common.jul_registrations')}
        subtitle={t('jul.plan_downstream_deliveries_using')}
        action={
          hasPermission(user, 'prereg:create') ? (
            <Button onClick={() => navigate('/jul/new')}>
              <Plus className="size-4" />
              {t('common.new_registration')}
            </Button>
          ) : undefined
        }
      />
      <JulTable />
    </div>
  )
}
