import { t } from '@awb/i18n'
import type { WeighingHoldInfo } from '@awb/contracts'
import { AlertTriangle } from '@/ui/icons'
import { formatKg } from '@/utils/weighbridge'

/** A weight that broke a limit was not saved; only a manager or a security card at the kiosk decides. */
export function HoldAlert({ hold }: { hold: WeighingHoldInfo }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-1">
        <p className="font-semibold">
          {t('weighbridge.held_since', {
            kg: formatKg(hold.weightKg),
            time: new Date(hold.heldAt).toLocaleTimeString('en-GB', {
              hour: '2-digit',
              minute: '2-digit',
            }),
          })}
        </p>
        <p>{hold.message}</p>
        <p>
          {hold.atKiosk
            ? t('weighbridge.manager_or_security_decides')
            : t('weighbridge.manager_decides')}
        </p>
      </div>
    </div>
  )
}
