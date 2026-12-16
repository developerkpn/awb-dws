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
          Held at {formatKg(hold.weightKg)} kg since{' '}
          {new Date(hold.heldAt).toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
          })}
        </p>
        <p>{hold.message}</p>
        <p>
          Nothing is saved until a manager decides in the manager app
          {hold.atKiosk ? ', or security taps their card at the kiosk to send the truck back' : ''}.
        </p>
      </div>
    </div>
  )
}
