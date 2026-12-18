import { Navigate, useNavigate } from 'react-router'
import { Button, PageHeader } from '@awb/ui'
import { useAuth } from '@/hooks/auth'
import { hasPermission } from '@/utils/permission'
import { isStaff } from '@/utils/role'
import { Plus } from '@/ui/icons'
import BelTable from '../_components/BelTable'

export default function ListBel() {
  const navigate = useNavigate()
  const { user } = useAuth()

  if (isStaff(user)) return <Navigate to="/registrations?type=bel" replace />

  return (
    <div className="space-y-6">
      <PageHeader
        title="BEL registrations"
        subtitle="Plan vendor deliveries using your SAP purchase orders."
        action={
          hasPermission(user, 'prereg:create') ? (
            <Button onClick={() => navigate('/bel/new')}>
              <Plus className="size-4" />
              New registration
            </Button>
          ) : undefined
        }
      />
      <BelTable />
    </div>
  )
}
