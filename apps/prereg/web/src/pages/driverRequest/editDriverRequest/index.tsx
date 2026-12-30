import { t } from '@awb/i18n'
import { useNavigate, useParams } from 'react-router'
import { RequestFormSkeleton } from '@/components/DriverRequestSkeleton'
import { useDriverRequest, useResubmitDriverRequest } from '@/hooks/driverRequest'
import ErrorState from '@/components/ErrorState'
import RequestForm from '../_components/RequestForm'
import { getErrorMessage } from '@/utils/errorHandler'
import type { DriverRequestFormData } from '@/types/driverRequest'

export default function EditDriverRequest() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { data: request, isLoading, error, refetch } = useDriverRequest(id ?? '')
  const resubmit = useResubmitDriverRequest()

  if (isLoading) {
    return <RequestFormSkeleton />
  }

  if (error || !request) {
    return (
      <ErrorState
        message={error ? getErrorMessage(error) : t('driver_request.request_data_not_found')}
        onRetry={() => refetch()}
      />
    )
  }

  const list = '/driver-requests' + (request.kind === 'VEHICLE' ? '?kind=vehicle' : '')

  const handleSubmit = async (data: DriverRequestFormData) => {
    try {
      await resubmit.mutateAsync({
        id: request.id,
        data,
      })

      navigate(list, {
        state: {
          notice: t('driver_request.revision_submitted'),
        },
      })
    } catch {
      // Error handled by form
    }
  }

  return (
    <RequestForm
      kind={request.kind}
      request={request}
      isSubmitting={resubmit.isPending}
      error={resubmit.error ? getErrorMessage(resubmit.error) : undefined}
      onSubmit={handleSubmit}
      onCancel={() => navigate(list)}
    />
  )
}
