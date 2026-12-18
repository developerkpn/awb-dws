import { useNavigate, useSearchParams } from 'react-router'
import { Button, PageHeader } from '@awb/ui'
import { useAuth } from '@/hooks/auth'
import { useBelList } from '@/hooks/bel'
import { useJulList } from '@/hooks/jul'
import { hasPermission } from '@/utils/permission'
import { canReview } from '@/utils/role'
import { Plus } from '@/ui/icons'
import JulTable from '@/pages/jul/_components/JulTable'
import BelTable from '@/pages/bel/_components/BelTable'
import type { RegistrationTab } from '@/types/registration'

const TABS: RegistrationTab[] = [
  {
    key: 'jul',
    label: 'JUL',
    hint: 'Customer deliveries',
  },
  {
    key: 'bel',
    label: 'BEL',
    hint: 'Vendor deliveries',
  },
]

export default function Registrations() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const type = params.get('type') === 'bel' ? 'bel' : 'jul'
  const reviewer = canReview(user)

  const julWaiting = useJulList({
    page: 1,
    limit: 1,
    status: 'SUBMITTED',
  })

  const belWaiting = useBelList({
    page: 1,
    limit: 1,
    sortBy: 'createdAt',
    sortOrder: 'desc',
    status: 'SUBMITTED',
  })

  const waiting = {
    jul: julWaiting.data?.total ?? 0,
    bel: belWaiting.data?.total ?? 0,
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Registrations"
        subtitle={
          reviewer
            ? 'Trucks registered by customers (JUL) and vendors (BEL). Open one to approve it.'
            : 'Trucks registered by customers (JUL) and vendors (BEL).'
        }
        action={
          hasPermission(user, 'prereg:create') ? (
            <Button onClick={() => navigate('/' + type + '/new')}>
              <Plus className="size-4" />
              New {type.toUpperCase()} registration
            </Button>
          ) : undefined
        }
      />
      <div
        role="tablist"
        aria-label="Registration type"
        className="flex gap-6 border-b border-stone-200"
      >
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={type === tab.key}
            onClick={() => setParams(tab.key === 'jul' ? {} : { type: tab.key })}
            className={`-mb-px flex items-center gap-2 border-b-2 px-1 pb-3 text-sm font-medium transition-colors ${
              type === tab.key
                ? 'border-brand-600 text-stone-900'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            {tab.label}
            <span className="font-normal text-stone-500">{tab.hint}</span>
            {waiting[tab.key] > 0 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                {waiting[tab.key]} waiting
              </span>
            )}
          </button>
        ))}
      </div>
      {type === 'jul' ? (
        <JulTable defaultStatus={reviewer ? 'SUBMITTED' : ''} />
      ) : (
        <BelTable defaultStatus={reviewer ? 'SUBMITTED' : ''} />
      )}
    </div>
  )
}
