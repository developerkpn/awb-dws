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
      setError('Enter why the weighbridge is freed.')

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
      setError(getErrorMessage(failure, 'Unable to free the weighbridge.'))
    }
  }

  return (
    <section
      aria-label={`Truck on ${weighbridge}`}
      className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-800">
        <Lock className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium tracking-wide text-amber-800 uppercase">
          On {weighbridge} now
        </p>
        <p className="mt-0.5 text-stone-900">
          <span className="text-lg font-semibold">{truck.plateNumber}</span>{' '}
          <span className="font-mono text-sm text-stone-600">{truck.registrationNumber}</span>
        </p>
        <p className="mt-0.5 text-sm text-stone-700">
          {truck.step === 'SECOND' ? 'Weighing out' : 'Weighing in'}
          {truck.lanePhase ? ' at the kiosk' : ''} · tapped in {formatClock(truck.tappedAt, now)} (
          {formatDuration(now - new Date(truck.tappedAt).getTime())} ago).{' '}
          {truck.lanePhase === 'CCTV_HOLD'
            ? 'Held by CCTV: the lane stays closed until a manager decides.'
            : truck.lanePhase === 'LIMIT_HOLD'
              ? 'Held over a limit: the lane stays closed until a manager decides or security sends the truck back.'
              : truck.lanePhase
                ? 'The lane lets no other truck in until this one is done or its session times out.'
                : 'The barrier lets no other truck in until this one is weighed or released.'}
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
            Release
          </Button>
        )}
        <Button
          type="button"
          icon={<Scale className="size-4" />}
          onClick={() => navigate(`/weighbridge/${truck.registrationId}`)}
        >
          {truck.step === 'SECOND' ? 'Weigh out' : 'Weigh in'}
        </Button>
      </div>
      {isOpen && (
        <Modal title={`Release ${weighbridge}`} size="md" onClose={() => setIsOpen(false)}>
          <div className="space-y-4 text-sm">
            <p className="text-stone-700">
              Free {weighbridge} from <span className="font-semibold">{truck.plateNumber}</span>{' '}
              without a weight? Use this only when the truck has left the scale. The registration
              stays as it is, and the truck taps again when it comes back.
            </p>
            <Field label="Reason" required>
              <Textarea
                rows={3}
                maxLength={250}
                autoFocus
                placeholder="e.g. Turned back before weighing, wrong weighbridge"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setIsOpen(false)}>
                Keep it
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={release.isPending}
                onClick={() => void confirm()}
              >
                Release {weighbridge}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}
