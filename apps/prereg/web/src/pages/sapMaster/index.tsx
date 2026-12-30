import { t } from '@awb/i18n'
import { Button, Card, CardBody, CardHeader, FormError, PageHeader, Skeleton } from '@awb/ui'
import type { SapMasterImportStatus } from '@awb/contracts'
import { useSapMasterSummary, useStartSapMasterImport } from '@/hooks/sapMaster'
import { Badge } from '@/ui/Badge'
import { Download } from '@/ui/icons'
import ErrorState from '@/components/ErrorState'
import { getErrorMessage } from '@/utils/errorHandler'
import type { BadgeVariant } from '@/types/ui'

const STATUS_TEXT: Record<SapMasterImportStatus, string> = {
  RUNNING: t('sap_master.status_running'),
  SUCCEEDED: t('sap_master.status_succeeded'),
  FAILED: t('sap_master.status_failed'),
}

const statusBadge: Record<SapMasterImportStatus, BadgeVariant> = {
  RUNNING: 'info',
  SUCCEEDED: 'active',
  FAILED: 'danger',
}

const dateTime = (value: string | null) => (value ? new Date(value).toLocaleString('en-GB') : '-')

export default function SapMaster() {
  const summary = useSapMasterSummary()
  const start = useStartSapMasterImport()
  const latest = summary.data?.latestImport
  const running = latest?.status === 'RUNNING'

  if (summary.isError)
    return (
      <ErrorState message={getErrorMessage(summary.error)} onRetry={() => void summary.refetch()} />
    )

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={t('common.sap_drivers_trucks')}
        subtitle={t('sap_master.download_the_drivers_and_trucks')}
        action={
          <Button
            isLoading={start.isPending}
            disabled={!summary.data || running}
            onClick={() => start.mutate()}
          >
            <Download className="size-4" />
            {running ? t('sap_master.downloading') : t('sap_master.download_from_sap')}
          </Button>
        }
      />
      {start.isError && <FormError message={getErrorMessage(start.error)} />}
      <Card>
        <CardHeader>
          <h2 className="font-semibold text-stone-900">{t('sap_master.registered_in_sap')}</h2>
        </CardHeader>
        <CardBody>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            {[
              [t('common.drivers'), summary.data?.drivers],
              [t('common.trucks'), summary.data?.vehicles],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-stone-500">{label}</dt>
                <dd className="mt-1 text-lg font-semibold text-stone-900">
                  {summary.isLoading ? (
                    <Skeleton
                      style={{
                        width: '5rem',
                        height: '1.25rem',
                      }}
                    />
                  ) : (
                    Number(value ?? 0).toLocaleString('en-US')
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm text-stone-500">{t('sap_master.drivers_and_trucks_found')}</p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader>
          <h2 className="font-semibold text-stone-900">{t('sap_master.last_download')}</h2>
        </CardHeader>
        <CardBody>
          {summary.isLoading ? (
            <Skeleton style={{ height: '3rem' }} />
          ) : latest ? (
            <div className="space-y-3">
              <dl className="grid gap-4 text-sm sm:grid-cols-4">
                {[
                  [
                    t('common.status'),
                    <Badge variant={statusBadge[latest.status]}>
                      {STATUS_TEXT[latest.status]}
                    </Badge>,
                  ],
                  [t('sap_master.started'), dateTime(latest.startedAt)],
                  [t('sap_master.finished'), dateTime(latest.finishedAt)],
                  [
                    t('common.received'),
                    t('sap_master.drivers_trucks', {
                      driverCount: latest.driverCount.toLocaleString('en-US'),
                      vehicleCount: latest.vehicleCount.toLocaleString('en-US'),
                    }),
                  ],
                ].map(([label, value]) => (
                  <div key={String(label)}>
                    <dt className="text-xs text-stone-500">{label}</dt>
                    <dd className="mt-1 font-medium text-stone-900">{value}</dd>
                  </div>
                ))}
              </dl>
              {latest.error && <FormError message={latest.error} />}
            </div>
          ) : (
            <p className="text-sm text-stone-500">{t('sap_master.no_download_has_run_yet')}</p>
          )}
        </CardBody>
      </Card>
    </div>
  )
}
