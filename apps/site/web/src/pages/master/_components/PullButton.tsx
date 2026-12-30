import { t } from '@awb/i18n'
import { rich } from '@awb/ui'
import { useState } from 'react'
import { isSapNotAvailable, usePullMaster } from '@/hooks/master'
import { Button } from '@/ui/Button'
import { CloudSync } from '@/ui/icons'
import { Modal } from '@/ui/Modal'
import { getErrorMessage } from '@/utils/errorHandler'
import { MASTER_INFO } from '@/utils/master'
import type { PullButtonProps } from '@/types/master'

export function PullButton({ kind, size = 'sm' }: PullButtonProps) {
  const pull = usePullMaster()
  const [notAvailable, setNotAvailable] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const label = MASTER_INFO[kind].label

  const run = async () => {
    setError(null)

    try {
      await pull.mutateAsync(kind)
    } catch (err) {
      if (isSapNotAvailable(err)) setNotAvailable(true)
      else setError(getErrorMessage(err, t('master.the_pull_from_sap_failed')))
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size={size}
        isLoading={pull.isPending}
        onClick={() => void run()}
      >
        <CloudSync className="size-4" />
        {t('master.pull_from_sap')}
      </Button>
      {error && (
        <p role="alert" className="text-xs text-brand-700">
          {error}
        </p>
      )}
      {notAvailable && (
        <Modal
          title={t('master.sap_service_in_progress')}
          onClose={() => setNotAvailable(false)}
          size="sm"
        >
          <div className="space-y-4">
            <p className="text-sm text-stone-600">
              {rich('master.no_sap_service', { label: <strong>{label.toLowerCase()}</strong> })}
            </p>
            <div className="flex justify-end">
              <Button onClick={() => setNotAvailable(false)}>{t('master.ok')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
