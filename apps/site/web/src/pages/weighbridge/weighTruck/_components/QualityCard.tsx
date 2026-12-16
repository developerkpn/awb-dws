import type { WeighingForm } from '@awb/contracts'
import { Input } from '@/ui/Field'
import { Flask } from '@/ui/icons'
import type { WeighForm } from '@/types/weighbridge'
import { DetailCard } from '@/components/DetailPage'

const TH = 'px-5 py-2.5 text-left text-xs font-medium whitespace-nowrap text-stone-500'
const TD = 'px-5 py-2.5'

/** QC of the truck: the estate's values from registration, the factory's typed at the 2nd weight. */
export function QualityCard({ data, form }: { data: WeighingForm; form: WeighForm }) {
  const second = data.step === 'SECOND'
  const errors = form.formState.errors.qualities

  if (data.qualities.length === 0) return null

  return (
    <DetailCard
      flush
      title="Quality"
      icon={<Flask className="size-4 text-stone-400" />}
      action={
        <span className="text-xs text-stone-500">
          {second ? 'Type the factory values from the lab' : 'Factory values come at weigh-out'}
        </span>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className={TH}>Quality</th>
              <th className={`${TH} text-right`}>Contract spec</th>
              <th className={`${TH} text-right`}>Estate</th>
              <th className={`${TH} ${second ? '' : 'text-right'}`}>Factory</th>
              <th className={TH}>Deducts net</th>
            </tr>
          </thead>
          <tbody>
            {data.qualities.map((quality, index) => (
              <tr key={quality.code} className="border-t border-stone-100">
                <td className={TD}>
                  <span className="font-medium text-stone-900">{quality.code}</span>
                  {quality.name && (
                    <span className="block text-xs text-stone-500">{quality.name}</span>
                  )}
                </td>
                <td className={`${TD} text-right tabular-nums text-stone-600`}>
                  {quality.sapSpecification || '—'}
                </td>
                <td className={`${TD} text-right font-medium tabular-nums`}>
                  {quality.estateValue || '—'}
                </td>
                <td className={`${TD} ${second ? 'py-1.5' : 'text-right text-stone-400'}`}>
                  {second ? (
                    <>
                      <Input
                        aria-label={`Factory value ${quality.code}`}
                        inputMode="decimal"
                        className="w-28 text-right tabular-nums"
                        {...form.register(`qualities.${index}.factoryValue`)}
                      />
                      {errors?.[index]?.factoryValue && (
                        <span className="mt-1 block text-xs text-red-600">
                          {errors[index].factoryValue.message}
                        </span>
                      )}
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={TD}>
                  {quality.isNetDeduction ? (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-200">
                      Yes
                    </span>
                  ) : (
                    <span className="text-stone-400">No</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DetailCard>
  )
}
