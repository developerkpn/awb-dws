import { t } from '@awb/i18n'
import { rich } from '@awb/ui'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useReleaseWeighbridge } from '@/hooks/weighbridge'
import { Button } from '@/ui/Button'
import { Field, FormError, Textarea } from '@/ui/Field'
import { Lock, LockOpen, Scale } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { formatClock, formatDuration } from '@/utils/date'
import { getErrorMessage } from '@/utils/errorHandler'
import type { TruckOnScaleProps } from '@/types/weighbridge'

/** The truck holding this PC's weighbridge: a manned tap-in (releasable) or an unmanned lane session. */
export function TruckOnScale({ weighbridge, truck, now }: TruckOnScaleProps) {
  const navigate = useNavigate()
  const release = useReleaseWeighbridge()
  const [isOpen, setIsOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setError(null)

    if (reason.trim().length < 3) {
      setError(t('weighbridge.enter_why_the_weighbridge'))

      return
    }

    try {
      await release.mutateAsync({
        registrationId: truck.registrationId,
        reason: reason.trim(),
      })

      setIsOpen(false)
      setReason('')
    } catch (failure) {
      setError(getErrorMessage(failure, t('weighbridge.unable_to_free_the_weighbridge')))
    }
  }

  return (
    <section
      aria-label={t('weighbridge.truck_on', { weighbridge })}
      className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-800">
        <Lock className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium tracking-wide text-amber-800 uppercase">
          {t('weighbridge.on_now', { weighbridge })}
        </p>
        <p className="mt-0.5 text-stone-900">
          <span className="text-lg font-semibold">{truck.plateNumber}</span>{' '}
          <span className="font-mono text-sm text-stone-600">{truck.registrationNumber}</span>
        </p>
        <p className="mt-0.5 text-sm text-stone-700">
          {truck.step === 'SECOND' ? t('weighbridge.weighing_out') : t('weighbridge.weighing_in')}
          {truck.lanePhase ? ` ${t('weighbridge.at_the_kiosk')}` : ''} ·{' '}
          {t('weighbridge.tapped_in', {
            time: formatClock(truck.tappedAt, now),
            duration: formatDuration(now - new Date(truck.tappedAt).getTime()),
          })}{' '}
          {truck.lanePhase === 'CCTV_HOLD'
            ? t('weighbridge.held_by_cctv_the_lane')
            : truck.lanePhase === 'LIMIT_HOLD'
              ? t('weighbridge.held_over_a_limit')
              : truck.lanePhase
                ? t('weighbridge.the_lane_lets_no_other')
                : t('weighbridge.the_barrier_lets_no_other')}
        </p>
      </div>
      <div className="flex gap-2">
        {!truck.lanePhase && (
          <Button
            type="button"
            variant="ghost"
            icon={<LockOpen className="size-4" />}
            onClick={() => {
              setError(null)
              setIsOpen(true)
            }}
          >
            {t('weighbridge.release')}
          </Button>
        )}
        <Button
          type="button"
          icon={<Scale className="size-4" />}
          onClick={() => navigate(`/weighbridge/${truck.registrationId}`)}
        >
          {truck.step === 'SECOND' ? t('weighbridge.weigh_out') : t('weighbridge.weigh_in')}
        </Button>
      </div>
      {isOpen && (
        <Modal
          title={t('weighbridge.release_with_weighbridge', { weighbridge })}
          size="md"
          onClose={() => setIsOpen(false)}
        >
          <div className="space-y-4 text-sm">
            <p className="text-stone-700">
              {rich('weighbridge.free_without_weight', {
                weighbridge,
                plate: <span className="font-semibold">{truck.plateNumber}</span>,
              })}
            </p>
            <Field label={t('common.reason')} required>
              <Textarea
                rows={3}
                maxLength={250}
                autoFocus
                placeholder={t('weighbridge.e_g_turned_back_before')}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setIsOpen(false)}>
                {t('weighbridge.keep_it')}
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={release.isPending}
                onClick={() => void confirm()}
              >
                {t('weighbridge.release_with_weighbridge', { weighbridge })}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}
