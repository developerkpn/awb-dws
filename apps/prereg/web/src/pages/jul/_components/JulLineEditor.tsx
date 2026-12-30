import { t } from '@awb/i18n'
import { Combobox, Field, IconButton, Input, Select } from '@awb/ui'
import { useDebounce } from '@/hooks/useDebounce'
import { useJulDrivers, useJulVehicles } from '@/hooks/jul'
import { X } from '@/ui/icons'
import QuantityInput from '@/components/QuantityInput'
import { quantityUnits, unitsText } from '@/utils/quantity'
import { transportLabel } from '@/utils/transport'
import type { EditableLine, JulLineEditorProps } from '@/types/jul'

export function JulLineEditor({
  line,
  index,
  customerId,
  update,
  remove,
  multi,
}: JulLineEditorProps) {
  const license = useDebounce(line.driverLicenseNumber ?? '', 400)
  const plate = useDebounce(line.vehiclePlateNumber ?? '', 400)
  const drivers = useJulDrivers(customerId, license)
  const vehicles = useJulVehicles(customerId, plate)

  const driverName = drivers.data?.find(
    (driver) => driver.licenseNumber === line.driverLicenseNumber,
  )?.name

  return (
    <div className="rounded-xl border border-stone-200 p-4">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-stone-900">
            {multi ? t('jul.truck_and_driver') : t('jul.truck', { index: index + 1 })}
            {!multi && (
              <span className="font-mono font-normal text-stone-500"> · DO {line.reference}</span>
            )}
          </p>
          <p className="mt-0.5 text-sm text-stone-500">
            {multi
              ? t('jul.one_truck_carries_every_do')
              : `${line.description}${
                  line.available
                    ? ' ' +
                      t('jul.available', {
                        available: unitsText(quantityUnits(line.available)),
                        uom: line.uom,
                      })
                    : ''
                }`}
          </p>
        </div>
        {!multi && (
          <IconButton label={t('jul.remove_truck', { index: index + 1 })} onClick={remove}>
            <X className="size-4" />
          </IconButton>
        )}
      </div>

      {multi && (
        <div className="mb-5 divide-y divide-stone-200 rounded-lg border border-stone-200">
          {multi.lines.map((item, idx) => (
            <div key={item.key} className="flex flex-wrap items-end justify-between gap-4 p-3">
              <div>
                <p className="font-medium text-stone-900">
                  DO {idx + 1} · <span className="font-mono">{item.reference}</span>
                </p>
                <p className="text-sm text-stone-500">
                  {item.description}
                  {item.available
                    ? ' ' +
                      t('jul.available', {
                        available: unitsText(quantityUnits(item.available)),
                        uom: item.uom,
                      })
                    : ''}
                </p>
              </div>
              <div className="flex items-end gap-2">
                <Field label={t('common.quantity')} required>
                  <QuantityInput
                    value={item.quantity}
                    onValueChange={(value) => multi.updateQuantity(item.key, value)}
                    placeholder={t('jul.quantity_in', { uom: item.uom })}
                    required
                  />
                </Field>
                <IconButton
                  label={t('jul.remove_do', { reference: item.reference })}
                  onClick={() => multi.removeLine(item.key)}
                >
                  <X className="size-4" />
                </IconButton>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
        {!multi && (
          <Field label={t('jul.quantity', { uom: line.uom })} required>
            <QuantityInput
              value={line.quantity}
              onValueChange={(quantity) =>
                update({
                  ...line,
                  quantity,
                })
              }
              placeholder={t('jul.quantity_in', { uom: line.uom })}
              required
            />
          </Field>
        )}
        <Field label={t('common.loading_date')} required>
          <Input
            type="date"
            required
            value={line.loadingDate ?? ''}
            onChange={(event) =>
              update({
                ...line,
                loadingDate: event.target.value || undefined,
              })
            }
          />
        </Field>
        <Field label={t('common.transport_mode')}>
          <Select
            value={line.mediaTransport}
            onChange={(event) =>
              update({
                ...line,
                mediaTransport: event.target.value as EditableLine['mediaTransport'],
              })
            }
          >
            {line.modes.map((mode) => (
              <option key={mode.code} value={mode.code}>
                {mode.code === mode.name
                  ? transportLabel(mode.code)
                  : `${mode.code} - ${mode.name}`}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={t('jul.driver_licence')}
          required
          hint={driverName ?? t('jul.search_by_licence_number')}
        >
          <Combobox
            value={line.driverLicenseNumber ?? ''}
            placeholder={t('jul.type_a_licence_number')}
            required
            isLoading={drivers.isFetching}
            emptyMessage={
              license.length < 2
                ? t('jul.type_at_least_2_characters')
                : t('jul.no_driver_registered_in_sap')
            }
            options={(drivers.data ?? []).map((driver) => ({
              value: driver.licenseNumber,
              label: driver.licenseNumber,
              description: driver.name,
            }))}
            onInputChange={(value) =>
              update({
                ...line,
                driverLicenseNumber: value,
              })
            }
            onSelect={(option) =>
              update({
                ...line,
                driverLicenseNumber: option.value,
              })
            }
          />
        </Field>
        <Field label={t('jul.vehicle_plate')} required hint={t('jul.search_by_plate_number_only')}>
          <Combobox
            value={line.vehiclePlateNumber ?? ''}
            placeholder={t('jul.type_a_plate_number')}
            required
            isLoading={vehicles.isFetching}
            emptyMessage={
              plate.length < 2
                ? t('jul.type_at_least_2_characters')
                : t('jul.no_vehicle_registered_in_sap')
            }
            options={(vehicles.data ?? []).map((vehicle) => ({
              value: vehicle,
              label: vehicle,
            }))}
            onInputChange={(value) =>
              update({
                ...line,
                vehiclePlateNumber: value.toUpperCase(),
              })
            }
            onSelect={(option) =>
              update({
                ...line,
                vehiclePlateNumber: option.value,
              })
            }
          />
        </Field>
        <Field label={t('common.remark')}>
          <Input
            value={line.remark ?? ''}
            maxLength={500}
            placeholder={t('jul.optional_note_for_logistics')}
            onChange={(event) =>
              update({
                ...line,
                remark: event.target.value,
              })
            }
          />
        </Field>
      </div>
    </div>
  )
}
