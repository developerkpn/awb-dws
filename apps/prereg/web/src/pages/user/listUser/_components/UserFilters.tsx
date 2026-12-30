import { t } from '@awb/i18n'
import { Button, Input, MultiSelect } from '@awb/ui'
import { Search } from '@/ui/icons'
import type { UserFiltersProps } from '@/types/user'

export default function UserFilters({ filters, options, onChange }: UserFiltersProps) {
  return (
    <div className="account-filter-toolbar" aria-label={t('user.account_filters')}>
      <div className="account-filter-search">
        <Input
          leadingIcon={<Search />}
          type="search"
          aria-label={t('user.search_accounts')}
          placeholder={t('user.search_accounts_2')}
          maxLength={100}
          value={filters.q}
          onChange={(event) => onChange({ q: event.target.value })}
        />
      </div>
      <MultiSelect
        label={t('common.roles')}
        options={
          options?.roles.map((role) => ({
            value: role.code,
            label: role.name,
            description: role.code !== role.name ? role.code : undefined,
          })) ?? []
        }
        values={filters.roles}
        onChange={(roles) => onChange({ roles })}
        disabled={!options}
      />
      <MultiSelect
        label={t('user.plants')}
        options={
          options?.plants.map((plant) => ({
            value: plant.id,
            label: plant.name,
            description: plant.code,
          })) ?? []
        }
        values={filters.plantIds}
        onChange={(plantIds) => onChange({ plantIds })}
        disabled={!options}
      />
      {(filters.q || filters.roles.length > 0 || filters.plantIds.length > 0) && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            onChange({
              q: '',
              roles: [],
              plantIds: [],
            })
          }
        >
          {t('user.clear_filters')}
        </Button>
      )}
    </div>
  )
}
