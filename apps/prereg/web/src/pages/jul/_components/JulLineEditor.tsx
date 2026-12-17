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
            {multi ? 'Truck and driver' : `Truck ${index + 1}`}
            {!multi && (
              <span className="font-mono font-normal text-stone-500"> · DO {line.reference}</span>
            )}
          </p>
          <p className="mt-0.5 text-sm text-stone-500">
            {multi
              ? 'One truck carries every DO below.'
              : `${line.description}${line.available ? ` · ${unitsText(quantityUnits(line.available))} ${line.uom} available` : ''}`}
          </p>
        </div>
        {!multi && (
          <IconButton label={`Remove truck ${index + 1}`} onClick={remove}>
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
                    ? ` · ${unitsText(quantityUnits(item.available))} ${item.uom} available`
                    : ''}
                </p>
              </div>
              <div className="flex items-end gap-2">
                <Field label="Quantity" required>
                  <QuantityInput
                    value={item.quantity}
                    onValueChange={(value) => multi.updateQuantity(item.key, value)}
                    placeholder={'Quantity in ' + item.uom}
                    required
                  />
                </Field>
                <IconButton
                  label={`Remove DO ${item.reference}`}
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
          <Field label={`Quantity (${line.uom})`} required>
            <QuantityInput
              value={line.quantity}
              onValueChange={(quantity) =>
                update({
                  ...line,
                  quantity,
                })
              }
              placeholder={'Quantity in ' + line.uom}
              required
            />
          </Field>
        )}
        <Field label="Loading date" required>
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
        <Field label="Transport mode">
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
          label="Driver licence"
          required
          hint={driverName ?? 'Search by licence number or name; only drivers registered in SAP.'}
        >
          <Combobox
            value={line.driverLicenseNumber ?? ''}
            placeholder="Type a licence number or name"
            required
            isLoading={drivers.isFetching}
            emptyMessage={
              license.length < 2
                ? 'Type at least 2 characters.'
                : 'No driver registered in SAP matches.'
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
        <Field
          label="Vehicle plate"
          required
          hint="Search by plate number; only vehicles registered in SAP."
        >
          <Combobox
            value={line.vehiclePlateNumber ?? ''}
            placeholder="Type a plate number"
            required
            isLoading={vehicles.isFetching}
            emptyMessage={
              plate.length < 2
                ? 'Type at least 2 characters.'
                : 'No vehicle registered in SAP matches.'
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
        <Field label="Remark">
          <Input
            value={line.remark ?? ''}
            maxLength={500}
            placeholder="Optional note for Logistics"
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
