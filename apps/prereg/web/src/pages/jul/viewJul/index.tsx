import { truckCount } from '@/utils/truckCount'
import { t } from '@awb/i18n'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { historyLabel } from '@/utils/history'
import type { JulRequestDetail } from '@awb/contracts'
import { Button, Card, CardBody, CardHeader, Field, Input, useConfirm } from '@awb/ui'
import { useJulAction, useJulConfiguration, useJulRequest } from '@/hooks/jul'
import { useAuth } from '@/hooks/auth'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { hasPermission } from '@/utils/permission'
import { isStaff } from '@/utils/role'
import { getErrorMessage } from '@/utils/errorHandler'
import { quantityUnits, unitsText } from '@/utils/quantity'
import { transportLabel } from '@/utils/transport'
import ErrorState from '@/components/ErrorState'
import { TruckPass } from '@/components/TruckPass'
import { Badge } from '@/ui'
import { ArrowLeft, CheckCircle, Pencil, RefreshCw } from '@/ui/icons'
import { JulSkeleton } from '../_components/JulSkeleton'
import { JulReviewLine } from '../_components/JulReviewLine'
import { CancelJulModal } from '../_components/CancelJulModal'
import {
  JUL_LINE_BADGE,
  JUL_REQUEST_BADGE,
  OPEN_LINE_STATUSES,
  dateText,
  dateTimeText,
} from '../_components/julStatus'
import type { ApprovalSelection } from '@/types/jul'

function nextStep(request: JulRequestDetail, canEdit: boolean, canReview: boolean) {
  switch (request.status) {
    case 'DRAFT':
      return canEdit ? t('jul.draft_fill_in_every_truck') : t('jul.the_customer_has_not_submitted')
    case 'SUBMITTED':
      return canReview ? t('jul.check_each_truck_enter') : t('jul.waiting_for_logistics_to_approve')
    case 'PROCESSING':
      return t('jul.sap_is_creating_the_loading')
    case 'PARTIAL':
      return t('jul.some_trucks_already')
    case 'COMPLETED':
      return t('jul.every_truck_has_its_loading')
    default:
      return null
  }
}

export default function ViewJul() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const query = useJulRequest(id)
  const config = useJulConfiguration()
  const action = useJulAction()
  const confirm = useConfirm()

  const [error, setError] = useState<string | null>(
    (location.state as { error?: string } | null)?.error ?? null,
  )

  const [password, setPassword] = useState('')
  const [cancelOpen, setCancelOpen] = useState(false)
  const [selected, setSelected] = useState<Record<string, ApprovalSelection>>({})

  useDocumentTitle(query.data?.number ?? t('jul.jul_detail'))

  if (query.isPending || config.isPending) return <JulSkeleton view="detail" />

  if (query.isError || config.isError)
    return (
      <ErrorState
        message={t('jul.unable_to_load_this_jul')}
        onRetry={() => {
          void query.refetch()
          void config.refetch()
        }}
      />
    )

  const request = query.data
  const badge = JUL_REQUEST_BADGE[request.status]
  const canEdit = hasPermission(user, 'prereg:update')
  const canReview = config.data.canReview
  const submitted = request.lines.filter((line) => ['SUBMITTED', 'SAP_RETRY'].includes(line.status))
  const open = request.lines.filter((line) => OPEN_LINE_STATUSES.includes(line.status))

  const kept = request.lines.filter(
    (line) => !OPEN_LINE_STATUSES.includes(line.status) && line.status !== 'CANCELLED',
  ).length

  const canCancel =
    canEdit && ['DRAFT', 'SUBMITTED', 'PARTIAL'].includes(request.status) && open.length > 0

  const tripCode = request.isMulti ? (request.lines[0]?.truckCode ?? null) : null
  const step = nextStep(request, canEdit, canReview)
  const quantity = (value: string, uom: string) => `${unitsText(quantityUnits(value))} ${uom}`

  const driverText = (line: JulRequestDetail['lines'][number]) =>
    line.driverName
      ? `${line.driverName} (${line.driverLicenseNumber})`
      : (line.driverLicenseNumber ?? '—')

  const truckDetails = (lines: typeof request.lines): [string, string][] => {
    const first = lines[0]

    return [
      [t('common.vehicle'), first?.vehiclePlateNumber ?? '—'],
      [t('common.driver'), first ? driverText(first) : '—'],
      ...lines.map((line): [string, string] => [
        'DO ' + line.referenceDocument,
        t('jul.loading_note', {
          loadingNoteNumber: line.loadingNoteNumber ?? '—',
          quantity: quantity(line.quantity, line.uom),
        }),
      ]),
      [t('common.plant'), first?.plantName ?? '—'],
      [t('common.loading_date'), dateText(first?.loadingDate)],
    ]
  }

  const approvals = Object.values(selected).filter((selection) =>
    submitted.some((line) => line.id === selection.id),
  )

  async function run(suffix: string, data: unknown) {
    setError(null)

    try {
      await action.mutateAsync({
        path: '/' + id + suffix,
        data,
      })

      setSelected({})

      return null
    } catch (err) {
      const message = getErrorMessage(err)

      setError(message)

      return message
    } finally {
      setPassword('')
    }
  }

  const submit = async () => {
    const ok = await confirm({
      title: t('common.submit_with_number', { number: request.number }),
      description: t('jul.this_reserves_the_quantity'),
      confirmLabel: t('common.submit'),
      variant: 'primary',
    })

    if (ok) void run('/submit', { version: request.version })
  }

  const approve = async () => {
    const ok = await confirm({
      title: t('jul.create_loading_notes'),
      description: t('jul.approve_truck_s_and_ask', { count: approvals.length }),
      confirmLabel: t('jul.approve_and_create'),
    })

    if (ok)
      void run('/approve', {
        version: request.version,
        lines: approvals,
        sapPassword: password || undefined,
      })
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={isStaff(user) ? '/registrations' : '/jul'}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900"
        >
          <ArrowLeft className="size-4" />
          {isStaff(user) ? t('common.back_to_registrations') : t('jul.back_to_jul_list')}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && request.status === 'DRAFT' && (
            <>
              <Button
                variant="outline"
                size="sm"
                icon={<Pencil className="size-3.5" />}
                disabled={action.isPending}
                onClick={() => navigate('/jul/' + id + '/edit')}
              >
                {t('common.edit')}
              </Button>
              <Button size="sm" isLoading={action.isPending} onClick={() => void submit()}>
                {t('common.submit')}
              </Button>
            </>
          )}
          {(request.status === 'PROCESSING' ||
            request.lines.some((line) => line.status === 'SAP_RETRY')) && (
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw className="size-3.5" />}
              isLoading={action.isPending}
              onClick={() => void run('/reconcile', {})}
            >
              {t('jul.check_sap_status')}
            </Button>
          )}
          {canCancel && (
            <Button
              variant="outline"
              size="sm"
              disabled={action.isPending}
              onClick={() => {
                setError(null)
                setCancelOpen(true)
              }}
            >
              {kept ? t('jul.cancel_remaining_trucks') : t('common.cancel_registration')}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      <Card>
        <CardHeader
          action={
            <div className="flex flex-wrap items-center gap-2">
              {request.isMulti && <Badge variant="internal">{t('jul.multi_do_trip')}</Badge>}
              <Badge variant={badge.variant}>{badge.label}</Badge>
            </div>
          }
        >
          <h2 className="font-mono text-lg font-semibold text-stone-900">{request.number}</h2>
        </CardHeader>
        <CardBody className="space-y-4">
          <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div>
              <p className="text-xs text-stone-500">{t('jul.customer')}</p>
              <p className="mt-1 font-medium text-stone-900">{request.customer.name}</p>
              <p className="text-stone-500">{request.customer.username}</p>
            </div>
            <div>
              <p className="text-xs text-stone-500">
                {request.isMulti ? t('jul.trip') : t('common.trucks')}
              </p>
              <p className="mt-1 font-medium text-stone-900">
                {request.isMulti
                  ? t('jul.1_truck_dos', { lineCount: request.lineCount })
                  : truckCount(request.lineCount)}
              </p>
              <p className="text-stone-500">{request.documents.join(', ')}</p>
            </div>
            <div>
              <p className="text-xs text-stone-500">{t('jul.loading_notes')}</p>
              <p className="mt-1 font-medium text-stone-900">
                {request.status === 'DRAFT'
                  ? t('jul.after_approval')
                  : t('jul.of_ready', {
                      completedCount: request.completedCount,
                      lineCount: request.lineCount,
                    })}
              </p>
            </div>
            <div>
              <p className="text-xs text-stone-500">{t('common.created_at')}</p>
              <p className="mt-1 text-stone-800">{dateTimeText(request.createdAt)}</p>
            </div>
          </div>
          {step && (
            <p className="rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-600 ring-1 ring-stone-200">
              {step}
            </p>
          )}
        </CardBody>
      </Card>

      {tripCode && <TruckPass code={tripCode} details={truckDetails(request.lines)} />}

      <fieldset disabled={action.isPending} className="space-y-6">
        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold text-stone-900">
              {request.isMulti ? t('jul.delivery_orders_on_this_trip') : t('common.trucks')}
            </h2>
          </CardHeader>
          <CardBody className="space-y-4">
            {request.lines.map((line, index) => {
              const lineBadge = JUL_LINE_BADGE[line.status]

              return (
                <div
                  key={line.id}
                  className="rounded-xl border border-stone-200 bg-stone-50/50 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-2.5">
                    <span className="text-sm font-semibold text-stone-900">
                      {request.isMulti ? `DO ${index + 1}` : t('jul.truck', { index: index + 1 })} ·{' '}
                      <span className="font-mono">{line.referenceDocument}</span>
                    </span>
                    <Badge variant={lineBadge.variant}>{lineBadge.label}</Badge>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <p className="text-stone-500">{t('common.material_plant')}</p>
                      <p className="mt-0.5 font-medium text-stone-900">{line.description}</p>
                      <p className="text-stone-500">
                        {line.sapPlant} — {line.plantName}
                      </p>
                      <p className="text-stone-500">
                        {line.variant === 'LCO' ? 'LCO' : t('jul.frc_to_lco')}
                        {line.stoNumber ? ` · STO ${line.stoNumber}` : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">{t('common.quantity')}</p>
                      <p className="mt-0.5 font-mono font-semibold text-stone-900">
                        {quantity(line.quantity, line.uom)}
                      </p>
                      {line.loadingNoteNumber && (
                        <p className="text-stone-500">
                          {t('jul.loading_note_with_loading_note_number', {
                            loadingNoteNumber: line.loadingNoteNumber,
                          })}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-stone-500">{t('common.driver_vehicle')}</p>
                      <p className="mt-0.5 font-medium text-stone-900">{driverText(line)}</p>
                      <p className="font-mono text-stone-600">{line.vehiclePlateNumber ?? '—'}</p>
                    </div>
                    <div>
                      <p className="text-stone-500">{t('common.schedule')}</p>
                      <p className="mt-0.5 font-medium text-stone-900">
                        {dateText(line.loadingDate)}
                      </p>
                      <p className="text-stone-500">{transportLabel(line.mediaTransport)}</p>
                    </div>
                  </div>

                  {line.remark && (
                    <p className="mt-2 border-t border-stone-200/70 pt-2 text-stone-600">
                      {t('common.remark_with_remark', { remark: line.remark })}
                    </p>
                  )}
                  {line.sapError && (
                    <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-rose-800">
                      {line.sapError}
                    </p>
                  )}
                  {line.status === 'SAP_RETRY' && (
                    <p className="mt-2 text-stone-500">{t('jul.sap_could_not_process')}</p>
                  )}
                  {line.status === 'SAP_FAILED' && (
                    <p className="mt-2 text-stone-500">{t('jul.this_truck_was_released_create')}</p>
                  )}
                  {!request.isMulti && line.truckCode && (
                    <div className="mt-3">
                      <TruckPass code={line.truckCode} details={truckDetails([line])} />
                    </div>
                  )}
                  {canReview && ['SUBMITTED', 'SAP_RETRY'].includes(line.status) && (
                    <div className="mt-3 text-sm">
                      <JulReviewLine
                        line={line}
                        selected={selected[line.id]}
                        change={(selection) =>
                          setSelected((current) => {
                            const next = { ...current }

                            if (selection) next[line.id] = selection
                            else delete next[line.id]

                            return next
                          })
                        }
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </CardBody>
        </Card>

        {request.jobs
          .filter((job) => !['COMPLETED', 'FAILED'].includes(job.status))
          .map((job) => (
            <Card key={job.id}>
              <CardBody>
                <p className="font-medium text-stone-900">
                  {t('jul.sap_processing', {
                    status: historyLabel(job.status),
                  })}
                </p>
                <p className="mt-1 text-sm text-stone-500">
                  {job.error ?? t('jul.waiting_for_sap_staging')}
                </p>
                {job.canResume && (
                  <Button
                    className="mt-4"
                    variant="secondary"
                    onClick={() =>
                      void run('/jobs/' + job.id + '/resume', {
                        sapPassword: password || undefined,
                      })
                    }
                  >
                    {t('jul.resume_staging')}
                  </Button>
                )}
              </CardBody>
            </Card>
          ))}

        {canReview && (submitted.length > 0 || request.jobs.some((job) => job.canResume)) && (
          <Card>
            <CardHeader>
              <h2 className="text-base font-semibold text-stone-900">{t('common.approve')}</h2>
              <p className="mt-1 text-sm text-stone-500">
                {request.isMulti ? t('jul.approve_every_do') : t('jul.tick_the_trucks_to_approve')}{' '}
                {t('jul.sap_creates_a_loading_note')}
              </p>
            </CardHeader>
            <CardBody>
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-60 flex-1">
                  <Field
                    label={t('jul.your_sap_password')}
                    hint={t('jul.used_for_this_request_only')}
                  >
                    <Input
                      type="password"
                      value={password}
                      autoComplete="off"
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </Field>
                </div>
                {submitted.length > 0 && (
                  <Button
                    icon={<CheckCircle className="size-4" />}
                    isLoading={action.isPending}
                    disabled={
                      (request.isMulti
                        ? approvals.length !== submitted.length
                        : !approvals.length) || !password
                    }
                    onClick={() => void approve()}
                  >
                    {t('jul.approve_create_loading_notes')}
                  </Button>
                )}
              </div>
            </CardBody>
          </Card>
        )}
      </fieldset>

      <Card>
        <CardHeader>
          <h2 className="text-base font-semibold text-stone-900">{t('common.activity_history')}</h2>
        </CardHeader>
        <CardBody>
          <ul className="space-y-2.5 text-xs">
            {request.history.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-100 pb-2 last:border-b-0"
              >
                <div>
                  <span className="font-semibold text-stone-900">{historyLabel(entry.action)}</span>
                  <span className="text-stone-600"> · {entry.actor ?? t('jul.system')}</span>
                  {entry.reason && (
                    <p className="mt-0.5 text-stone-600">
                      {t('common.reason_with_reason', { reason: entry.reason })}
                    </p>
                  )}
                </div>
                <span className="text-stone-500">{dateTimeText(entry.createdAt)}</span>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      {cancelOpen && (
        <CancelJulModal
          number={request.number}
          cancelled={open.length}
          kept={kept}
          isPending={action.isPending}
          onConfirm={(reason) =>
            run('/cancel', {
              version: request.version,
              reason,
            })
          }
          onClose={() => setCancelOpen(false)}
        />
      )}
    </div>
  )
}
