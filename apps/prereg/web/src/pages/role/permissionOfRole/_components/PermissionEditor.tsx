import { t } from '@awb/i18n'
import { tableLayout } from '@/ui/loadingLayouts'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button, Table, useConfirm } from '@awb/ui'
import { usePermissions } from '@/hooks/permission'
import { usePagination } from '@/hooks/usePagination'
import { useSorting } from '@/hooks/useSorting'
import { permissionSortFields } from '@awb/contracts'
import { useDebounce } from '@/hooks/useDebounce'
import { Input } from '@/ui/Field'
import { PageHeader } from '@/ui/Card'
import ErrorState from '@/components/ErrorState'
import { getErrorMessage } from '@/utils/errorHandler'
import { permissionName } from '@/utils/permissionName'
import type { Permission } from '@/types/permission'
import type { PermissionEditorProps } from '@/types/permission'

const moduleLabel = (module: string) =>
  ({
    admin: t('common.administration'),
    prereg: 'Pre-registration',
    documents: t('common.documents'),
    sync: t('role.synchronization'),
  })[module] ?? module

export default function PermissionEditor({ role, onSave }: PermissionEditorProps) {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const pagination = usePagination()
  const { sortBy, sortDirection, sorting } = useSorting(permissionSortFields, 'module')
  const q = useDebounce(pagination.q)

  const permissions = usePermissions({
    page: pagination.page,
    limit: pagination.limit,
    q,
    sortBy,
    sortDirection,
  })

  const [draft, setDraft] = useState<string[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const admin = role.code === 'ADMIN'
  const selected = draft ?? role.permissionCodes

  const dirty =
    !admin &&
    (selected.length !== role.permissionCodes.length ||
      selected.some((code) => !role.permissionCodes.includes(code)))

  const disabled = admin || !role.isActive || saving

  const toggle = (codes: string[], checked: boolean) => {
    setDraft(
      checked
        ? [...new Set([...selected, ...codes])]
        : selected.filter((code) => !codes.includes(code)),
    )

    setNotice('')
    setError('')
  }

  const save = async () => {
    setSaving(true)
    setError('')

    try {
      await onSave(role.id, selected)
      setDraft(null)
      setNotice(t('role.permissions_saved'))
    } catch (failure) {
      setError(getErrorMessage(failure))
    } finally {
      setSaving(false)
    }
  }

  const leave = async () => {
    if (
      !dirty ||
      (await confirm({
        title: t('role.discard_permission_changes'),
        description: t('role.your_unsaved_permission_changes_will'),
        confirmLabel: t('common.discard_changes'),
        variant: 'danger',
      }))
    )
      navigate('/roles')
  }

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" onClick={() => void leave()}>
        {t('role.all_roles')}
      </Button>
      <PageHeader
        title={t('role.permissions_of', { role: role.name })}
        subtitle={role.description ?? t('role.manage_access_for', { code: role.code })}
        action={
          <span className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-500">
            {role.code}
          </span>
        }
      />
      {admin && (
        <p className="flex items-center gap-2 rounded-lg border border-brand-100 bg-brand-50/50 p-4 text-xs text-brand-800">
          {t('role.administrators_always_have_full_access')}
        </p>
      )}
      {!role.isActive && (
        <p role="alert" className="text-sm text-brand-700">
          {t('role.this_role_is_inactive')}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Input
            aria-label={t('role.search_permissions')}
            placeholder={t('role.find_a_permission_or_module')}
            value={pagination.q}
            onChange={(event) => pagination.onSearchChange(event.target.value)}
          />
        </div>
        <p className="text-xs text-stone-400">
          {admin
            ? t('role.full_access')
            : t('role.permissions_selected_across_all_pages', { count: selected.length })}
        </p>
      </div>
      {permissions.error ? (
        <ErrorState
          message={getErrorMessage(permissions.error)}
          onRetry={() => void permissions.refetch()}
        />
      ) : (
        <Table<Permission>
          sorting={{
            ...sorting,
            isLoading: permissions.isFetching,
          }}
          aria-label={t('common.role_permissions')}
          data={permissions.data?.items ?? []}
          keyExtractor={(permission) => permission.code}
          isLoading={permissions.isPending}
          pagination={{
            ...pagination,
            total: permissions.data?.total ?? 0,
            isLoading: permissions.isFetching,
          }}
          groupBy={(permission) => permission.module}
          renderGroupHeader={(module, items) => {
            const count = admin
              ? items.length
              : items.filter((permission) => selected.includes(permission.code)).length

            return (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-xs font-semibold text-stone-700">
                  {moduleLabel(module)}
                  <span className="text-xs font-normal text-stone-500">
                    {t('role.on_this_page', {
                      count,
                      count2: items.length,
                    })}
                  </span>
                </h2>
                <label className="flex items-center gap-2 whitespace-nowrap text-xs text-stone-500">
                  <input
                    type="checkbox"
                    aria-label={t('role.select_page_of_permissions', {
                      module: moduleLabel(module),
                    })}
                    checked={count === items.length}
                    ref={(input) => {
                      if (input) input.indeterminate = count > 0 && count < items.length
                    }}
                    disabled={disabled}
                    onChange={(event) =>
                      toggle(
                        items.map((permission) => permission.code),
                        event.target.checked,
                      )
                    }
                    className="size-4 accent-brand-700"
                  />
                  {t('role.select_page')}
                </label>
              </div>
            )
          }}
          columns={tableLayout('permissions', [
            {
              key: 'select',
              header: t('common.access'),
              width: 70,
              render: (permission) => (
                <input
                  type="checkbox"
                  aria-label={`${role.code}: ${permissionName(permission)}`}
                  checked={admin || selected.includes(permission.code)}
                  disabled={disabled}
                  onChange={(event) => toggle([permission.code], event.target.checked)}
                  className="size-4 accent-brand-700"
                />
              ),
            },
            {
              key: 'permission',
              header: t('common.permission'),
              sortKey: 'name',
              sortHint: t('role.sort_permissions_within_each_module'),
              render: (permission) => (
                <div>
                  <p className="font-medium text-stone-700">{permissionName(permission)}</p>
                  <p className="mt-1 break-all text-xs text-stone-500">{permission.code}</p>
                </div>
              ),
            },
            {
              key: 'module',
              header: t('common.module'),
              sortKey: 'module',
              render: (permission) => (
                <span className="text-xs text-stone-500">{moduleLabel(permission.module)}</span>
              ),
            },
            {
              key: 'action',
              header: t('common.action'),
              sortKey: 'action',
              sortHint: t('role.sort_actions_within_each_module'),
              render: (permission) => (
                <span className="rounded-md bg-stone-100 px-2 py-1 text-xs font-medium capitalize text-stone-500">
                  {permission.code.split(':').at(-1)?.replaceAll('-', ' ')}
                </span>
              ),
            },
          ])}
        />
      )}
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white/95 px-5 py-4 shadow-lg shadow-stone-900/5 backdrop-blur">
        <div>
          {error ? (
            <p role="alert" className="text-xs text-brand-700">
              {error}
            </p>
          ) : notice ? (
            <p role="status" className="text-xs font-medium text-emerald-700">
              {notice}
            </p>
          ) : (
            <p className="text-xs text-stone-500">
              {dirty ? t('common.you_have_unsaved_changes') : t('role.all_changes_saved')}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={!dirty || saving}
            onClick={() => {
              setDraft(null)
              setError('')
              setNotice('')
            }}
          >
            {t('common.discard')}
          </Button>
          <Button
            size="sm"
            disabled={!dirty || disabled}
            isLoading={saving}
            onClick={() => void save()}
          >
            {t('common.save_changes')}
          </Button>
        </div>
      </div>
    </div>
  )
}
