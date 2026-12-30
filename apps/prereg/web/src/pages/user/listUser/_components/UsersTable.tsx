import { t } from '@awb/i18n'
import { tableLayout } from '@/ui/loadingLayouts'
import { Table, type TableColumn } from '@/ui/Table'
import { IconButton } from '@/ui/Button'
import { Pencil, PowerOff, Power, KeyRound } from '@/ui/icons'
import PlantAccess from './PlantAccess'
import type { AccountListItem } from '@/types/user'
import type { UsersTableProps } from '@/types/user'

export default function UsersTable({
  sorting,
  pagination,
  users,
  isLoading,
  isSaving,
  onEdit,
  onStatusChange,
  onResetPassword,
}: UsersTableProps) {
  const columns: TableColumn<AccountListItem>[] = [
    {
      key: 'name',
      header: t('common.user'),
      sortKey: 'name',
      render: (user) => (
        <div className="account-identity-cell">
          <p className="font-medium text-stone-900" title={user.name}>
            {user.name}
          </p>
          <p className="text-xs text-stone-500" title={user.username}>
            {user.username}
          </p>
        </div>
      ),
    },
    {
      key: 'role',
      header: t('common.role'),
      sortKey: 'role',
      render: (user) => (
        <div className="account-role-cell">
          <p className="text-sm text-stone-700">{user.roleName}</p>
          <p className="text-xs text-stone-500">
            {user.accountType === 'PARTNER' ? t('user.business_partner') : t('user.internal_staff')}
          </p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: t('common.contact'),
      sortKey: 'email',
      sortHint: t('user.sort_by_email'),
      render: (user) => (
        <div className="account-contact-cell">
          {user.email && (
            <p className="text-xs text-stone-600" title={user.email}>
              {user.email}
            </p>
          )}
          {user.phone && (
            <p className="text-xs text-stone-500" title={user.phone}>
              {user.phone}
            </p>
          )}
          {!user.email && !user.phone && (
            <span className="text-xs text-stone-500">{t('user.not_provided')}</span>
          )}
        </div>
      ),
    },
    {
      key: 'plants',
      header: t('common.plant_access'),
      sortKey: 'plantAccess',
      sortHint: t('user.sort_by_number_of_assigned'),
      render: (user) => <PlantAccess user={user} />,
    },
    {
      key: 'status',
      header: t('common.status'),
      sortKey: 'isActive',
      render: (user) => (
        <span className="text-sm text-stone-600">
          {user.isActive ? t('common.active') : t('common.inactive')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      render: (user) => (
        <div className="flex items-center justify-end gap-1.5">
          <IconButton label={t('common.edit')} disabled={isSaving} onClick={() => onEdit(user.id)}>
            <Pencil className="size-3.5" />
          </IconButton>
          <IconButton
            label={user.isActive ? t('user.deactivate') : t('user.activate')}
            disabled={isSaving}
            onClick={() => onStatusChange(user)}
          >
            {user.isActive ? (
              <PowerOff className="size-3.5 text-brand-700" />
            ) : (
              <Power className="size-3.5 text-emerald-700" />
            )}
          </IconButton>
          <IconButton
            label={t('common.reset_password')}
            disabled={isSaving}
            onClick={() => onResetPassword(user)}
          >
            <KeyRound className="size-3.5" />
          </IconButton>
        </div>
      ),
    },
  ]

  return (
    <Table
      minWidth="62rem"
      sorting={sorting}
      pagination={pagination}
      aria-label={t('user.user_accounts')}
      columns={tableLayout('accounts', columns)}
      data={users}
      keyExtractor={(u) => u.id}
      isLoading={isLoading}
      emptyMessage={t('user.no_accounts_found')}
      emptyDescription={t('user.try_adjusting_your_search')}
    />
  )
}
