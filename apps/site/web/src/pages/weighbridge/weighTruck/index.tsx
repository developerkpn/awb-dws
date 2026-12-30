import { t } from '@awb/i18n'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useForm, type FieldPath } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  weighingFirstInput,
  weighingSecondInput,
  type WeighingForm,
  type WeighingSecondData,
  type WeighingSecondInput,
} from '@awb/contracts'
import { DetailPage } from '@/components/DetailPage'
import ErrorState from '@/components/ErrorState'
import { serverFieldErrors } from '@/hooks/registration'
import { useSaveWeight, useWeighingForm } from '@/hooks/weighbridge'
import { FormError } from '@/ui/Field'
import { getErrorMessage } from '@/utils/errorHandler'
import { formatKg } from '@/utils/weighbridge'
import type { WeighForm } from '@/types/weighbridge'
import { CctvCard } from './_components/CctvCard'
import { DeliveryOrdersCard } from './_components/DeliveryOrdersCard'
import { DetailsCard } from './_components/DetailsCard'
import { HoldAlert } from './_components/HoldAlert'
import { OtherPartyCard } from './_components/OtherPartyCard'
import { QualityCard } from './_components/QualityCard'
import { TareHistoryCard } from './_components/TareHistoryCard'
import { TruckHero } from './_components/TruckHero'
import { WeighPanel } from './_components/WeighPanel'

function WeighTruckForm({ data }: { data: WeighingForm }) {
  const navigate = useNavigate()
  const save = useSaveWeight(data.registrationId, data.step)
  const [serverError, setServerError] = useState<string | null>(null)
  const back = () => navigate(`/weighbridge?step=${data.step}`)

  const form: WeighForm = useForm<WeighingSecondInput, unknown, WeighingSecondData>({
    resolver: zodResolver(
      data.step === 'FIRST' ? weighingFirstInput : weighingSecondInput,
    ) as never,
    defaultValues: {
      weightKg: '',
      deliveryNote: data.deliveryNote ?? '',
      isDifferentEstate: data.isDifferentEstate,
      ticketRemark: data.ticketRemark ?? '',
      reportRemark: data.reportRemark ?? '',
      sealNumber: data.sealNumber ?? '',
      additionalInfo: data.additionalInfo ?? '',
      manualReason: '',
      qualities: data.qualities.map((quality) => ({
        code: quality.code,
        factoryValue: quality.factoryValue ?? '',
      })),
    },
  })

  const onValid = async (values: WeighingSecondData) => {
    setServerError(null)

    try {
      const saved = await save.mutateAsync(values)

      navigate(`/weighbridge?step=${data.step}`, {
        state: {
          saved:
            (data.step === 'FIRST'
              ? t('weighbridge.1st_weight_saved_on', {
                  plateNumber: data.plateNumber,
                  weighingNumber: saved.weighingNumber,
                })
              : t('weighbridge.2nd_weight_saved_on_net', {
                  plateNumber: data.plateNumber,
                  weighingNumber: saved.weighingNumber,
                  netKg: formatKg(saved.netKg),
                })) +
            (saved.isOverTare ? ` ${t('weighbridge.marked_over_tare')}` : '') +
            (saved.cctvMessage ? ` ${saved.cctvMessage}` : ''),
        },
      })
    } catch (error) {
      for (const [key, messages] of Object.entries(serverFieldErrors(error))) {
        if (messages?.[0])
          form.setError(key as FieldPath<WeighingSecondInput>, { message: messages[0] })
      }

      setServerError(getErrorMessage(error, t('weighbridge.unable_to_save_the_weight')))
    }
  }

  return (
    <DetailPage
      back={{
        label: t('common.weighbridge'),
        onClick: back,
      }}
      alerts={data.hold ? <HoldAlert hold={data.hold} /> : <FormError message={serverError} />}
      aside={
        <WeighPanel
          data={data}
          form={form}
          isSaving={save.isPending}
          onSave={() => void form.handleSubmit(onValid)()}
          onBack={back}
        />
      }
    >
      <TruckHero data={data} />
      <CctvCard data={data} />
      <div className="grid gap-5 lg:grid-cols-2">
        <TareHistoryCard data={data} form={form} />
        <OtherPartyCard data={data} />
      </div>
      <DeliveryOrdersCard data={data} />
      <QualityCard data={data} form={form} />
      <DetailsCard form={form} />
    </DetailPage>
  )
}

export default function WeighTruck() {
  const { registrationId = '' } = useParams()
  const navigate = useNavigate()
  const query = useWeighingForm(registrationId)

  if (query.isError)
    return (
      <DetailPage
        back={{
          label: t('common.weighbridge'),
          onClick: () => navigate('/weighbridge'),
        }}
      >
        <ErrorState
          message={getErrorMessage(query.error, t('weighbridge.unable_to_open_this_truck'))}
          onRetry={() => void query.refetch()}
        />
      </DetailPage>
    )

  if (query.isPending)
    return (
      <DetailPage>
        <p className="py-10 text-center text-sm text-stone-500">
          {t('weighbridge.loading_the_truck')}
        </p>
      </DetailPage>
    )

  return <WeighTruckForm key={query.data.step} data={query.data} />
}
