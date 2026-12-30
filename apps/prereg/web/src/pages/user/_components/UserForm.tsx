import { t } from '@awb/i18n'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  Button,
  Field,
  Input,
  Select,
  FormError,
  FormSection,
  PageHeader,
  PageSkeleton,
  useConfirm,
} from '@awb/ui'
import { ArrowLeft, Users, ShieldCheck, Save } from '@/ui/icons'
import { useUserOptions } from '@/hooks/user'
import { getErrorMessage } from '@/utils/errorHandler'
import type { UserFormData } from '@/types/user'
import { userFormSchema } from './schema'
import type { UserFormProps } from '@/types/user'
import './account-form.css'

const defaults: UserFormData = {
  name: '',
  username: '',
  email: '',
  phone: '',
  accountType: 'INTERNAL',
  role: 'LOGISTIC',
  plantIds: [],
}

export default function UserForm({ user, isSubmitting, error, onSubmit, onCancel }: UserFormProps) {
  const confirm = useConfirm()

  const form = useForm<UserFormData>({
    resolver: zodResolver(userFormSchema),
    defaultValues: user
      ? {
          name: user.name,
          username: user.username,
          email: user.email ?? '',
          phone: user.phone ?? '',
          accountType: user.accountType,
          role: user.role,
          plantIds: user.plantAccess.map((item) => item.id),
        }
      : defaults,
  })

  const values = form.watch()
  const errors = form.formState.errors
  const partnerAccount = values.accountType === 'PARTNER'
  const options = useUserOptions()

  const roles =
    options.data?.roles.filter(
      (role) => partnerAccount === ['CUSTOMER', 'VENDOR'].includes(role.code),
    ) ?? []

  const flags = { shouldDirty: true }

  const cancel = async () => {
    if (
      !form.formState.isDirty ||
      (await confirm({
        title: t('user.discard_account_changes'),
        description: t('user.your_unsaved_account_details_will'),
        confirmLabel: t('common.discard_changes'),
        variant: 'danger',
      }))
    )
      onCancel()
  }

  const changeType = (type: UserFormData['accountType']) => {
    form.setValue('accountType', type, flags)
    form.setValue('role', type === 'PARTNER' ? 'CUSTOMER' : 'LOGISTIC', flags)
    form.setValue('plantIds', [], flags)
    form.resetField('username', { defaultValue: '' })
    form.clearErrors(['accountType', 'role', 'plantIds'])
  }

  if (options.isPending)
    return (
      <PageSkeleton
        message={t('user.loading_account_options')}
        view="form"
        back
        partner={partnerAccount}
      />
    )

  return (
    <div className="account-workspace">
      <Button
        size="sm"
        variant="ghost"
        icon={<ArrowLeft />}
        disabled={isSubmitting}
        onClick={() => void cancel()}
      >
        {t('user.back_to_accounts')}
      </Button>
      <PageHeader
        title={user ? t('user.edit_account') : t('user.create_a_new_account')}
        subtitle={
          user
            ? t('user.update_the_profile_and_access', { username: user.username })
            : t('user.set_up_a_profile_choose')
        }
      />
      <form noValidate onSubmit={form.handleSubmit(onSubmit)}>
        <FormError message={error} />
        {options.error && (
          <div className="account-options-error">
            <FormError message={getErrorMessage(options.error)} />
            <Button variant="secondary" size="sm" onClick={() => void options.refetch()}>
              {t('user.retry_options')}
            </Button>
          </div>
        )}
        <div className="account-layout">
          <fieldset disabled={isSubmitting} className="account-sections">
            <FormSection
              step="01"
              title={t('user.account_identity')}
              description={t('user.who_is_this_account')}
            >
              <div
                className="account-type-options"
                role="radiogroup"
                aria-label={t('user.account_type')}
              >
                {(['INTERNAL', 'PARTNER'] as const).map((type) => (
                  <label
                    key={type}
                    className="account-type-card"
                    data-selected={values.accountType === type}
                  >
                    <input
                      type="radio"
                      name="accountType"
                      value={type}
                      checked={values.accountType === type}
                      disabled={!!user}
                      onChange={() => changeType(type)}
                    />
                    <Users />
                    <span>
                      <strong>
                        {type === 'INTERNAL'
                          ? t('user.internal_staff')
                          : t('user.business_partner')}
                      </strong>
                      <small>
                        {type === 'INTERNAL'
                          ? t('user.your_operations_and_support_teams')
                          : t('user.customers_vendors_and_intercompany')}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
              {user && <p className="account-note">{t('user.account_type_and_username')}</p>}
              <div className="account-fields">
                <Field
                  label={partnerAccount ? t('user.company_partner_name') : t('common.full_name')}
                  htmlFor="account-name"
                  required
                  error={errors.name?.message}
                >
                  <Input
                    id="account-name"
                    autoComplete="name"
                    placeholder={
                      partnerAccount ? t('user.company_name') : t('user.enter_their_full_name')
                    }
                    maxLength={150}
                    {...form.register('name')}
                  />
                </Field>
                <Field
                  label={t('common.role')}
                  htmlFor="account-role"
                  required
                  error={errors.role?.message}
                >
                  <Select
                    id="account-role"
                    value={values.role}
                    onChange={(event) => {
                      form.setValue('role', event.target.value, {
                        ...flags,
                        shouldValidate: form.formState.isSubmitted,
                      })

                      if (!user && partnerAccount) form.resetField('username', { defaultValue: '' })
                    }}
                  >
                    {roles.map((role) => (
                      <option key={role.id} value={role.code}>
                        {role.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="account-full-width">
                  <Field
                    label={partnerAccount ? t('user.username_sap_code') : t('common.username')}
                    htmlFor="account-username"
                    required
                    error={errors.username?.message}
                    hint={
                      partnerAccount
                        ? t('user.use_the_business_partners_sap')
                        : t('user.letters_numbers_dots_underscores')
                    }
                  >
                    <Input
                      id="account-username"
                      autoComplete="off"
                      placeholder={
                        partnerAccount
                          ? t('user.enter_the_sap_code')
                          : t('user.e_g_operations_team')
                      }
                      maxLength={100}
                      readOnly={!!user}
                      {...form.register('username')}
                    />
                  </Field>
                </div>
              </div>
            </FormSection>
            <FormSection
              step="02"
              title={t('user.contact_details')}
              description={t('user.optional_contact_information')}
            >
              <div className="account-fields">
                <Field
                  label={t('user.email_address')}
                  htmlFor="account-email"
                  error={errors.email?.message}
                >
                  <Input
                    id="account-email"
                    type="email"
                    autoComplete="email"
                    placeholder={t('user.name_company_com')}
                    maxLength={254}
                    {...form.register('email')}
                  />
                </Field>
                <Field
                  label={t('common.phone_number')}
                  htmlFor="account-phone"
                  error={errors.phone?.message}
                >
                  <Input
                    id="account-phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="+62"
                    maxLength={40}
                    {...form.register('phone')}
                  />
                </Field>
              </div>
            </FormSection>
            {partnerAccount && (
              <FormSection
                step="03"
                title={t('common.plant_access')}
                description={t('user.select_the_plants_this_business')}
              >
                <div className="account-plant-options">
                  {options.data?.plants.map((plant) => (
                    <label key={plant.id} className="account-choice">
                      <input type="checkbox" value={plant.id} {...form.register('plantIds')} />
                      <span>
                        <strong>{plant.name}</strong>
                        <small>{plant.code}</small>
                      </span>
                    </label>
                  ))}
                </div>
              </FormSection>
            )}
          </fieldset>
          <aside className="account-summary" aria-label={t('user.account_summary')}>
            <div className="account-summary-icon">
              <ShieldCheck />
            </div>
            <span className="account-eyebrow">{t('user.account_preview')}</span>
            <h2>{values.name || t('user.your_new_account')}</h2>
            <p>{values.username || t('user.username_not_set')}</p>
            <dl>
              <div>
                <dt>{t('user.account_type')}</dt>
                <dd>{partnerAccount ? t('user.business_partner') : t('user.internal_staff')}</dd>
              </div>
              <div>
                <dt>{t('common.role')}</dt>
                <dd>{roles.find((role) => role.code === values.role)?.name ?? values.role}</dd>
              </div>
              {partnerAccount && (
                <div>
                  <dt>{t('common.plant_access')}</dt>
                  <dd>{t('user.selected', { count: values.plantIds.length })}</dd>
                </div>
              )}
            </dl>
            <div className="account-summary-note">
              {user
                ? t('user.saving_access_changes_ends')
                : t('user.sign_in_credentials_are_generated')}
            </div>
          </aside>
        </div>
        <div className="account-save-bar">
          <p>
            {form.formState.isDirty
              ? t('common.you_have_unsaved_changes')
              : user
                ? t('user.account_details_are_up')
                : t('user.complete_the_required_fields')}
          </p>
          <div>
            <Button variant="secondary" disabled={isSubmitting} onClick={() => void cancel()}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              icon={<Save />}
              isLoading={isSubmitting}
              disabled={options.isPending || !!options.error}
            >
              {user ? t('common.save_changes') : t('user.create_account')}
            </Button>
          </div>
        </div>
      </form>
    </div>
  )
}
