import { t } from '@awb/i18n'
import { rich } from '@awb/ui'
import { AlertTriangle, Scale } from '@/ui/icons'
import type { PcWeighbridgeProps } from '@/types/weighbridge'

/** The weighbridge this PC saves weights on (K-86), so a missing setup shows before a truck is opened. */
export function PcWeighbridge({ weighbridge, pcIp }: PcWeighbridgeProps) {
  if (weighbridge)
    return (
      <p className="flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-sm text-emerald-800 ring-1 ring-emerald-200">
        <Scale className="size-4" />
        <span>
          {rich('weighbridge.this_pc_weighs_on', {
            weighbridge: <span className="font-semibold">{weighbridge}</span>,
          })}
        </span>
      </p>
    )

  return (
    <p
      role="alert"
      className="flex max-w-md items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      {t('weighbridge.pc_cannot_save', {
        pcIp: pcIp || t('weighbridge.unknown_address'),
      })}
    </p>
  )
}
