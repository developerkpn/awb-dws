import { t } from '@awb/i18n'
import type { BelPoItemChoice, BelTransportMode } from '@awb/contracts'
import { Button, Combobox, Field, Input, Select } from '@awb/ui'
import QuantityInput from '@/components/QuantityInput'
import { useBelDrivers, useBelVehicles } from '@/hooks/bel'
import { useDebounce } from '@/hooks/useDebounce'
import type { BelLineDraft } from '@/types/bel'
import { X } from '@/ui/icons'
import { quantityUnits, unitsText } from '@/utils/quantity'
import { TRANSPORT_OPTIONS } from '@/utils/transport'

export default function BelLineEditor({
  index,
  line,
  vendorId,
  poChoices,
  editableBonusByDoc,
  usedByOtherLines,
  canRemove,
  onChange,
  onRemove,
}: {
  index: number
  line: BelLineDraft
  vendorId?: string
  poChoices: BelPoItemChoice[]
  editableBonusByDoc: Record<string, bigint>
  usedByOtherLines: bigint
  canRemove: boolean
  onChange: (next: BelLineDraft) => void
  onRemove: () => void
}) {
  const debouncedDriver = useDebounce(line.driverLicenseNumber, 200)
  const debouncedVehicle = useDebounce(line.vehiclePlateNumber, 200)

  const drivers = useBelDrivers(debouncedDriver, vendorId, Boolean(vendorId))
  const vehicles = useBelVehicles(debouncedVehicle, vendorId, Boolean(vendorId))

  const selectedPo = poChoices.find((choice) => choice.id === line.documentId)
  const docBonus = selectedPo ? (editableBonusByDoc[selectedPo.id] ?? 0n) : 0n

  const remainingForLine = selectedPo
    ? quantityUnits(selectedPo.availableQuantity) + docBonus - usedByOtherLines
    : 0n

  const requestedUnits = line.quantity ? quantityUnits(line.quantity) : 0n
  const exceedsQuota = Boolean(selectedPo) && requestedUnits > remainingForLine

  const driverOptions = (drivers.data ?? []).map((driver) => ({
    value: driver.licenseNumber,
    label: driver.licenseNumber,
    description: driver.name,
  }))

  const vehicleOptions = (vehicles.data ?? []).map((plateNumber) => ({
    value: plateNumber,
    label: plateNumber,
  }))

  return (
    <div
      className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
      data-testid={`bel-line-${index}`}
    >
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900">
          {t('bel.allocation', {
            index: index + 1,
            po: selectedPo ? ` · PO ${selectedPo.poNumber}/${selectedPo.poItem}` : '',
          })}
        </h3>
        {canRemove && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon={<X className="size-3.5" />}
            onClick={onRemove}
          >
            {t('bel.remove_line')}
          </Button>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-3">
        <Field
          label={t('bel.quantity', {
            uom: selectedPo ? ` (${selectedPo.uom})` : '',
          })}
          hint={
            selectedPo
              ? t('bel.max', {
                  remainingForLine: unitsText(remainingForLine > 0n ? remainingForLine : 0n),
                  uom: selectedPo.uom,
                })
              : t('bel.select_a_po_item_first')
          }
          error={
            exceedsQuota && selectedPo
              ? t('bel.exceeds_remaining_po_quota', {
                  remainingForLine: unitsText(remainingForLine > 0n ? remainingForLine : 0n),
                  uom: selectedPo.uom,
                })
              : null
          }
          required
        >
          <QuantityInput
            aria-label={t('bel.quantity_line', { index: index + 1 })}
            placeholder="0"
            value={line.quantity}
            onValueChange={(nextQuantity) =>
              onChange({
                ...line,
                quantity: nextQuantity,
              })
            }
          />
        </Field>

        <Field label={t('bel.planned_loading_date')} required>
          <Input
            aria-label={t('bel.loading_date_line', { index: index + 1 })}
            type="date"
            value={line.loadingDate}
            onChange={(event) =>
              onChange({
                ...line,
                loadingDate: event.target.value,
              })
            }
          />
        </Field>

        <Field label={t('common.transport_mode')} required>
          <Select
            aria-label={t('bel.transport_mode_line', { index: index + 1 })}
            value={line.mediaTransport}
            onChange={(event) =>
              onChange({
                ...line,
                mediaTransport: event.target.value as BelTransportMode,
              })
            }
          >
            {TRANSPORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('bel.driver_sim')} hint={t('bel.registered_sap_master_driver')} required>
          <Combobox
            aria-label={t('bel.driver_sim_line', { index: index + 1 })}
            placeholder={t('bel.search_license_number_or_driver')}
            value={line.driverLicenseNumber}
            options={driverOptions}
            isLoading={drivers.isFetching}
            emptyMessage={t('bel.no_registered_sap_driver_matched')}
            onInputChange={(nextValue) =>
              onChange({
                ...line,
                driverLicenseNumber: nextValue,
              })
            }
            onSelect={(option) =>
              onChange({
                ...line,
                driverLicenseNumber: option.value,
              })
            }
          />
        </Field>

        <Field
          label={t('bel.vehicle_plate')}
          hint={t('bel.registered_sap_master_vehicle')}
          required
        >
          <Combobox
            aria-label={t('bel.vehicle_plate_line', { index: index + 1 })}
            placeholder={t('bel.search_vehicle_plate')}
            value={line.vehiclePlateNumber}
            options={vehicleOptions}
            isLoading={vehicles.isFetching}
            emptyMessage={t('bel.no_registered_sap_vehicle_matched')}
            onInputChange={(nextValue) =>
              onChange({
                ...line,
                vehiclePlateNumber: nextValue,
              })
            }
            onSelect={(option) =>
              onChange({
                ...line,
                vehiclePlateNumber: option.value,
              })
            }
          />
        </Field>

        <Field label={t('common.remark')}>
          <Input
            aria-label={t('bel.remark_line', { index: index + 1 })}
            placeholder={t('bel.optional_remark_for_logistics')}
            value={line.remark}
            onChange={(event) =>
              onChange({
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
