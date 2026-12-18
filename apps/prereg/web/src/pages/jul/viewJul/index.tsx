import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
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
  historyLabel,
} from '../_components/julStatus'
import type { ApprovalSelection } from '@/types/jul'

function nextStep(request: JulRequestDetail, canEdit: boolean, canReview: boolean) {
  switch (request.status) {
    case 'DRAFT':
      return canEdit
        ? 'Draft: fill in every truck, then submit. Logistics approves it and SAP creates a loading note per truck.'
        : 'The customer has not submitted this registration yet.'
    case 'SUBMITTED':
      return canReview
        ? 'Check each truck, enter your SAP password and approve to create the loading notes.'
        : 'Waiting for Logistics to approve. Each truck gets its QR pass once SAP confirms its loading note.'
    case 'PROCESSING':
      return 'SAP is creating the loading notes. Use "Check SAP status" to refresh.'
    case 'PARTIAL':
      return 'Some trucks already have a loading note and a QR pass; the others are still open.'
    case 'COMPLETED':
      return 'Every truck has its loading note. Give each driver their QR pass to show at the plant.'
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

  useDocumentTitle(query.data?.number ?? 'JUL detail')

  if (query.isPending || config.isPending) return <JulSkeleton view="detail" />

  if (query.isError || config.isError)
    return (
      <ErrorState
        message="Unable to load this JUL registration."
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
      ['Vehicle', first?.vehiclePlateNumber ?? '—'],
      ['Driver', first ? driverText(first) : '—'],
      ...lines.map((line): [string, string] => [
        'DO ' + line.referenceDocument,
        `Loading note ${line.loadingNoteNumber ?? '—'} · ${quantity(line.quantity, line.uom)}`,
      ]),
      ['Plant', first?.plantName ?? '—'],
      ['Loading date', dateText(first?.loadingDate)],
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
      title: `Submit ${request.number}?`,
      description:
        'This reserves the quantity on the delivery order and sends the trucks to Logistics for approval.',
      confirmLabel: 'Submit',
      variant: 'primary',
    })

    if (ok) void run('/submit', { version: request.version })
  }

  const approve = async () => {
    const ok = await confirm({
      title: 'Create loading notes?',
      description: `Approve ${approvals.length} truck(s) and ask SAP to create their loading notes.`,
      confirmLabel: 'Approve and create',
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
          {isStaff(user) ? 'Back to registrations' : 'Back to JUL list'}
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
                Edit
              </Button>
              <Button size="sm" isLoading={action.isPending} onClick={() => void submit()}>
                Submit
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
              Check SAP status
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
              {kept ? 'Cancel remaining trucks' : 'Cancel registration'}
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
              {request.isMulti && <Badge variant="internal">Multi-DO trip</Badge>}
              <Badge variant={badge.variant}>{badge.label}</Badge>
            </div>
          }
        >
          <h2 className="font-mono text-lg font-semibold text-stone-900">{request.number}</h2>
        </CardHeader>
        <CardBody className="space-y-4">
          <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div>
              <p className="text-xs text-stone-500">Customer</p>
              <p className="mt-1 font-medium text-stone-900">{request.customer.name}</p>
              <p className="text-stone-500">{request.customer.username}</p>
            </div>
            <div>
              <p className="text-xs text-stone-500">{request.isMulti ? 'Trip' : 'Trucks'}</p>
              <p className="mt-1 font-medium text-stone-900">
                {request.isMulti
                  ? `1 truck · ${request.lineCount} DOs`
                  : `${request.lineCount} truck${request.lineCount === 1 ? '' : 's'}`}
              </p>
              <p className="text-stone-500">{request.documents.join(', ')}</p>
            </div>
            <div>
              <p className="text-xs text-stone-500">Loading notes</p>
              <p className="mt-1 font-medium text-stone-900">
                {request.status === 'DRAFT'
                  ? 'After approval'
                  : `${request.completedCount} of ${request.lineCount} ready`}
              </p>
            </div>
            <div>
              <p className="text-xs text-stone-500">Created at</p>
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
              {request.isMulti ? 'Delivery orders on this trip' : 'Trucks'}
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
                      {request.isMulti ? `DO ${index + 1}` : `Truck ${index + 1}`} ·{' '}
                      <span className="font-mono">{line.referenceDocument}</span>
                    </span>
                    <Badge variant={lineBadge.variant}>{lineBadge.label}</Badge>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <p className="text-stone-500">Material & plant</p>
                      <p className="mt-0.5 font-medium text-stone-900">{line.description}</p>
                      <p className="text-stone-500">
                        {line.sapPlant} — {line.plantName}
                      </p>
                      <p className="text-stone-500">
                        {line.variant === 'LCO' ? 'LCO' : 'FRC to LCO'}
                        {line.stoNumber ? ` · STO ${line.stoNumber}` : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-stone-500">Quantity</p>
                      <p className="mt-0.5 font-mono font-semibold text-stone-900">
                        {quantity(line.quantity, line.uom)}
                      </p>
                      {line.loadingNoteNumber && (
                        <p className="text-stone-500">Loading note {line.loadingNoteNumber}</p>
                      )}
                    </div>
                    <div>
                      <p className="text-stone-500">Driver & vehicle</p>
                      <p className="mt-0.5 font-medium text-stone-900">{driverText(line)}</p>
                      <p className="font-mono text-stone-600">{line.vehiclePlateNumber ?? '—'}</p>
                    </div>
                    <div>
                      <p className="text-stone-500">Schedule</p>
                      <p className="mt-0.5 font-medium text-stone-900">
                        {dateText(line.loadingDate)}
                      </p>
                      <p className="text-stone-500">{transportLabel(line.mediaTransport)}</p>
                    </div>
                  </div>

                  {line.remark && (
                    <p className="mt-2 border-t border-stone-200/70 pt-2 text-stone-600">
                      Remark: {line.remark}
                    </p>
                  )}
                  {line.sapError && (
                    <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-rose-800">
                      {line.sapError}
                    </p>
                  )}
                  {line.status === 'SAP_RETRY' && (
                    <p className="mt-2 text-stone-500">
                      SAP could not process this truck yet. Logistics can push it again once the
                      document is free; the quantity stays reserved until then.
                    </p>
                  )}
                  {line.status === 'SAP_FAILED' && (
                    <p className="mt-2 text-stone-500">
                      This truck was released. Create a new registration after the SAP error is
                      fixed.
                    </p>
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
                  SAP processing · {historyLabel(job.status)}
                </p>
                <p className="mt-1 text-sm text-stone-500">
                  {job.error ?? 'Waiting for SAP staging to confirm a loading-note number.'}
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
                    Resume staging
                  </Button>
                )}
              </CardBody>
            </Card>
          ))}

        {canReview && (submitted.length > 0 || request.jobs.some((job) => job.canResume)) && (
          <Card>
            <CardHeader>
              <h2 className="text-base font-semibold text-stone-900">Approve</h2>
              <p className="mt-1 text-sm text-stone-500">
                {request.isMulti
                  ? 'Approve every DO of the trip together.'
                  : 'Tick the trucks to approve above.'}{' '}
                SAP creates a loading note for each approved truck.
              </p>
            </CardHeader>
            <CardBody>
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-60 flex-1">
                  <Field label="Your SAP password" hint="Used for this request only; never saved.">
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
                    Approve & create loading notes
                  </Button>
                )}
              </div>
            </CardBody>
          </Card>
        )}
      </fieldset>

      <Card>
        <CardHeader>
          <h2 className="text-base font-semibold text-stone-900">Activity history</h2>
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
                  <span className="text-stone-600"> · {entry.actor ?? 'System'}</span>
                  {entry.reason && <p className="mt-0.5 text-stone-600">Reason: {entry.reason}</p>}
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
