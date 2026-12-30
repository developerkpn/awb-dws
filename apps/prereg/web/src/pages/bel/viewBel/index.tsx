import { formatDate, t } from '@awb/i18n'
import { historyLabel } from '@/utils/history'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { Button, Card, CardBody, CardHeader, Field, Input, PageHeader, useConfirm } from '@awb/ui'
import ErrorState from '@/components/ErrorState'
import { TruckPass } from '@/components/TruckPass'
import { PERMISSION } from '@/constant/PERMISSION'
import { useAuth } from '@/hooks/auth'
import { useApproveBel, useBelDetail, useRejectBel, useSubmitBel } from '@/hooks/bel'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { Badge, Modal } from '@/ui'
import { ArrowLeft, CheckCircle, Pencil, XCircle } from '@/ui/icons'
import { getErrorMessage } from '@/utils/errorHandler'
import { hasPermission } from '@/utils/permission'
import { isStaff } from '@/utils/role'
import { quantityUnits, unitsText } from '@/utils/quantity'
import { BelSkeleton } from '../_components/BelSkeleton'
import CancelBelModal from '../_components/CancelBelModal'
import { transportLabel } from '@/utils/transport'
import { BEL_STATUS_BADGE } from '../_components/belStatus'

export default function BelDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const { user } = useAuth()

  const detailQuery = useBelDetail(id)
  const submitMutation = useSubmitBel(id ?? '')
  const approveMutation = useApproveBel(id ?? '')
  const rejectMutation = useRejectBel(id ?? '')

  const [rejectOpen, setRejectOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [reasonText, setReasonText] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)

  useDocumentTitle(detailQuery.data?.number ?? t('bel.bel_detail'))

  if (user?.role === 'CUSTOMER') {
    return <Navigate to="/forbidden" replace />
  }

  if (detailQuery.isLoading) {
    return <BelSkeleton view="detail" />
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('bel.bel_registration')} />
        <ErrorState
          message={getErrorMessage(detailQuery.error, t('bel.could_not_load_bel_registration'))}
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    )
  }

  const detail = detailQuery.data
  const statusBadge = BEL_STATUS_BADGE[detail.status]
  const canUpdate = hasPermission(user, PERMISSION.PREREG.UPDATE)

  const canApprove =
    user?.role === 'ADMIN' ||
    (user?.role === 'LOGISTIC' && hasPermission(user, PERMISSION.PREREG.APPROVE))

  const handleSubmit = async () => {
    const ok = await confirm({
      title: t('common.submit_with_number', { number: detail.number }),
      description: t('bel.this_reserves_the_po_quota'),
      confirmLabel: t('bel.submit_bel'),
      variant: 'primary',
    })

    if (!ok) return

    setActionError(null)

    try {
      await submitMutation.mutateAsync(detail.version)
    } catch (error) {
      setActionError(getErrorMessage(error, t('bel.could_not_submit_bel_registration')))
    }
  }

  const handleApprove = async () => {
    const ok = await confirm({
      title: t('bel.approve', { number: detail.number }),
      description: t('bel.the_allocations_are_approved'),
      confirmLabel: t('bel.approve_stage'),
      variant: 'primary',
    })

    if (!ok) return

    setActionError(null)

    try {
      await approveMutation.mutateAsync({
        version: detail.version,
      })
    } catch (error) {
      setActionError(getErrorMessage(error, t('bel.could_not_approve_bel_registration')))
    }
  }

  const handleRejectConfirm = async () => {
    const trimmed = reasonText.trim()

    if (trimmed.length < 3) {
      setActionError(t('common.enter_a_reason_of_at'))

      return
    }

    setActionError(null)

    try {
      await rejectMutation.mutateAsync({
        reason: trimmed,
        version: detail.version,
      })

      setRejectOpen(false)
      setReasonText('')
    } catch (error) {
      setActionError(getErrorMessage(error, t('bel.could_not_reject_bel_registration')))
    }
  }

  const busy = submitMutation.isPending || approveMutation.isPending || rejectMutation.isPending

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={isStaff(user) ? '/registrations?type=bel' : '/bel'}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900"
        >
          <ArrowLeft className="size-4" />
          {isStaff(user) ? t('common.back_to_registrations') : t('bel.back_to_bel_list')}
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {canUpdate && ['DRAFT', 'REJECTED'].includes(detail.status) && (
            <>
              <Button
                variant="outline"
                size="sm"
                icon={<Pencil className="size-3.5" />}
                onClick={() => navigate(`/bel/${detail.id}/edit`)}
              >
                {t('common.edit')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={busy}
                onClick={() => void handleSubmit()}
              >
                {t('common.submit')}
              </Button>
            </>
          )}

          {canApprove && detail.status === 'SUBMITTED' && (
            <>
              <Button
                variant="primary"
                size="sm"
                icon={<CheckCircle className="size-3.5" />}
                isLoading={busy}
                onClick={() => void handleApprove()}
              >
                {t('common.approve')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={<XCircle className="size-3.5" />}
                disabled={busy}
                onClick={() => {
                  setActionError(null)
                  setReasonText('')
                  setRejectOpen(true)
                }}
              >
                {t('common.reject')}
              </Button>
            </>
          )}

          {canUpdate && ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(detail.status) && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                setActionError(null)
                setCancelOpen(true)
              }}
            >
              {t('bel.cancel_bel')}
            </Button>
          )}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {actionError}
        </div>
      )}

      <div className="space-y-6">
        <Card>
          <CardHeader action={<Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>}>
            <h2 className="font-mono text-lg font-semibold text-stone-900">{detail.number}</h2>
          </CardHeader>
          <CardBody>
            <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
              <div>
                <p className="text-xs text-stone-500">{t('bel.vendor')}</p>
                <p className="mt-1 font-medium text-stone-900">{detail.vendor.name}</p>
                <p className="text-stone-500">{detail.vendor.username}</p>
              </div>
              <div>
                <p className="text-xs text-stone-500">{t('bel.allocations_approved')}</p>
                <p className="mt-1 font-medium text-stone-900">
                  {detail.approvedCount} / {detail.lineCount}
                </p>
              </div>
              <div>
                <p className="text-xs text-stone-500">{t('common.created_at')}</p>
                <p className="mt-1 text-stone-800">
                  {formatDate(new Date(detail.createdAt), {
                    timeZone: 'Asia/Jakarta',
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
              </div>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold text-stone-900">
              {t('bel.po_allocation_lines')}
            </h2>
          </CardHeader>
          <CardBody className="space-y-4">
            {detail.lines.map((line) => {
              const lineBadge = BEL_STATUS_BADGE[line.status]

              return (
                <div
                  key={line.id}
                  className="rounded-xl border border-stone-200 bg-stone-50/50 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-2.5">
                    <span className="font-mono text-sm font-semibold text-stone-900">
                      PO {line.poNumber} / {line.poItem}
                    </span>
                    <Badge variant={lineBadge.variant}>{lineBadge.label}</Badge>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <p className="text-stone-500">{t('common.material_plant')}</p>
                      <p className="mt-0.5 font-medium text-stone-900">
                        {line.material} · {line.description}
                      </p>
                      <p className="text-stone-500">
                        {line.sapPlant} — {line.plantName}
                      </p>
                    </div>

                    <div>
                      <p className="text-stone-500">{t('bel.allocated_po_qty')}</p>
                      <p className="mt-0.5 font-mono font-semibold text-stone-900">
                        {unitsText(quantityUnits(line.quantity))} {line.uom}
                      </p>
                      <p className="text-stone-500">
                        {t('bel.ordered_gr', {
                          orderedQuantity: unitsText(quantityUnits(line.orderedQuantity)),
                          sapReceivedQuantity: unitsText(quantityUnits(line.sapReceivedQuantity)),
                          uom: line.uom,
                        })}
                      </p>
                    </div>

                    <div>
                      <p className="text-stone-500">{t('common.driver_vehicle')}</p>
                      <p className="mt-0.5 font-medium text-stone-900">
                        {line.driverName ?? '—'} ({line.driverLicenseNumber ?? '—'})
                      </p>
                      <p className="font-mono text-stone-600">{line.vehiclePlateNumber ?? '—'}</p>
                    </div>

                    <div>
                      <p className="text-stone-500">{t('common.schedule')}</p>
                      <p className="mt-0.5 font-medium text-stone-900">
                        {line.loadingDate ?? '—'} · {transportLabel(line.mediaTransport)}
                      </p>
                    </div>
                  </div>

                  {line.remark && (
                    <p className="mt-2 border-t border-stone-200/70 pt-2 text-stone-600">
                      {t('common.remark_with_remark', { remark: line.remark })}
                    </p>
                  )}

                  {line.truckCode && (
                    <div className="mt-3">
                      <TruckPass
                        code={line.truckCode}
                        details={[
                          [t('common.vehicle'), line.vehiclePlateNumber ?? '—'],
                          [
                            t('common.driver'),
                            `${line.driverName ?? '—'} (${line.driverLicenseNumber ?? '—'})`,
                          ],
                          ['PO', `${line.poNumber} / ${line.poItem}`],
                          [t('common.plant'), `${line.sapPlant} — ${line.plantName}`],
                          [t('common.loading_date'), line.loadingDate ?? '—'],
                        ]}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold text-stone-900">
              {t('common.activity_history')}
            </h2>
          </CardHeader>
          <CardBody>
            <ul className="space-y-2.5 text-xs">
              {detail.history.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-100 pb-2 last:border-b-0"
                >
                  <div>
                    <span className="font-semibold text-stone-900">
                      {historyLabel(entry.action)}
                    </span>
                    {entry.actor && <span className="text-stone-600"> · {entry.actor}</span>}
                    {entry.reason && (
                      <p className="mt-0.5 text-stone-600">
                        {t('common.reason_with_reason', { reason: entry.reason })}
                      </p>
                    )}
                  </div>
                  <span className="text-stone-500">
                    {formatDate(new Date(entry.createdAt), {
                      timeZone: 'Asia/Jakarta',
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>

      {rejectOpen && (
        <Modal
          title={t('bel.reject', { number: detail.number })}
          onClose={() => setRejectOpen(false)}
        >
          <div className="space-y-4">
            <p className="text-sm text-stone-600">{t('bel.rejecting_releases_the_reserved_po')}</p>
            <Field label={t('common.reason')} required>
              <Input
                aria-label={t('bel.action_reason')}
                placeholder={t('bel.enter_reason_min_3_characters')}
                value={reasonText}
                onChange={(event) => setReasonText(event.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRejectOpen(false)}>
                {t('common.close')}
              </Button>
              <Button variant="danger" isLoading={busy} onClick={() => void handleRejectConfirm()}>
                {t('bel.confirm_rejection')}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {cancelOpen && <CancelBelModal registration={detail} onClose={() => setCancelOpen(false)} />}
    </div>
  )
}
