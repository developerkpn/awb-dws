import { PERMISSION } from '@awb/contracts'
import { t } from '@awb/i18n'

const NAMES: Record<string, string> = {
  [PERMISSION.USER.READ]: t('permission.view_accounts'),
  [PERMISSION.USER.CREATE]: t('permission.create_accounts'),
  [PERMISSION.USER.UPDATE]: t('permission.update_accounts'),
  [PERMISSION.USER.RESET_PASSWORD]: t('permission.reset_passwords'),
  [PERMISSION.ROLE.READ]: t('permission.view_roles'),
  [PERMISSION.ROLE.UPDATE]: t('permission.update_roles'),
  [PERMISSION.PREREG.READ]: t('permission.view_preregs'),
  [PERMISSION.PREREG.CREATE]: t('permission.create_preregs'),
  [PERMISSION.PREREG.UPDATE]: t('permission.update_preregs'),
  [PERMISSION.PREREG.DELETE]: t('permission.delete_preregs'),
  [PERMISSION.PREREG.APPROVE]: t('permission.approve_preregs'),
  [PERMISSION.DOCUMENT.READ]: t('permission.read_documents'),
  [PERMISSION.DOCUMENT.CREATE]: t('permission.upload_documents'),
}

export const permissionName = (permission: { code: string; name: string }) =>
  NAMES[permission.code] ?? permission.name
