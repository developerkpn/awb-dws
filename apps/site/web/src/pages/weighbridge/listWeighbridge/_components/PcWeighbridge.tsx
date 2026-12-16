import { AlertTriangle, Scale } from '@/ui/icons'
import type { PcWeighbridgeProps } from '@/types/weighbridge'

/** The weighbridge this PC saves weights on (K-86), so a missing setup shows before a truck is opened. */
export function PcWeighbridge({ weighbridge, pcIp }: PcWeighbridgeProps) {
  if (weighbridge)
    return (
      <p className="flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-sm text-emerald-800 ring-1 ring-emerald-200">
        <Scale className="size-4" />
        This PC weighs on <span className="font-semibold">{weighbridge}</span>
      </p>
    )

  return (
    <p
      role="alert"
      className="flex max-w-md items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      This PC ({pcIp || 'unknown address'}) is not set up for a weighbridge, so weights cannot be
      saved here. Ask an admin to set it as the PC IP of its weighbridge controllers.
    </p>
  )
}
