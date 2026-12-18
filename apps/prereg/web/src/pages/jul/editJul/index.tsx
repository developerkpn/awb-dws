import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import type { JulDraftInput, JulRequestDetail, JulVariant } from '@awb/contracts'
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Combobox,
  Field,
  FormError,
  FormSection,
  Select,
  PageHeader,
  Skeleton,
} from '@awb/ui'
import {
  useJulAction,
  useJulConfiguration,
  useJulDocumentLookup,
  useJulReferences,
  useJulRequest,
  useJulStos,
} from '@/hooks/jul'
import { useAuth } from '@/hooks/auth'
import { getErrorMessage } from '@/utils/errorHandler'
import { quantityUnits, unitsText } from '@/utils/quantity'
import type {
  EditableLine,
  JulChecklistItem,
  JulConfiguration,
  JulDocumentOption,
} from '@/types/jul'
import { tomorrow } from '@/utils/date'
import ErrorState from '@/components/ErrorState'
import { ArrowLeft, CheckCircle, Plus } from '@/ui/icons'
import { JulSkeleton } from '../_components/JulSkeleton'
import { JulLineEditor } from '../_components/JulLineEditor'
import { JulDocumentDetails } from '../_components/JulDocumentDetails'

const MODES = [
  {
    multi: false,
    label: 'Single DO',
    description: 'Each truck loads one DO. Add as many trucks as you need.',
  },
  {
    multi: true,
    label: 'Multi-DO trip',
    description: 'One truck carries several DOs of the same plant.',
  },
]

function JulForm({ config, initial }: { config: JulConfiguration; initial?: JulRequestDetail }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const isInternal = ['ADMIN', 'LOGISTIC', 'COMMERCIAL'].includes(user?.role ?? '')
  const first = initial?.lines[0]

  const [customerId, setCustomerId] = useState(
    initial?.customer.id ?? (isInternal ? '' : (user?.id ?? '')),
  )

  const [isMulti, setIsMulti] = useState(initial?.isMulti ?? false)

  const [referenceText, setReferenceText] = useState(
    initial?.isMulti ? '' : (first?.referenceDocument ?? ''),
  )

  const [variant, setVariant] = useState<JulVariant>('LCO')
  const [selected, setSelected] = useState<JulDocumentOption | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fetchingDocument, setFetchingDocument] = useState(false)
  const autoLoaded = useRef(false)

  const [lines, setLines] = useState<EditableLine[]>(
    () =>
      initial?.lines.map((line) => ({
        id: line.id,
        key: line.id,
        documentId: line.documentId,
        reference: line.referenceDocument,
        description: line.description,
        uom: line.uom,
        sapPlant: line.sapPlant,
        variant: line.variant,
        stoNumber: line.stoNumber ?? undefined,
        quantity: line.quantity,
        loadingDate: line.loadingDate ?? undefined,
        driverLicenseNumber: line.driverLicenseNumber ?? undefined,
        vehiclePlateNumber: line.vehiclePlateNumber ?? undefined,
        mediaTransport: line.mediaTransport as EditableLine['mediaTransport'],
        remark: line.remark ?? undefined,
        modes: [
          {
            code: line.mediaTransport,
            name: line.mediaTransport,
          },
        ],
      })) ?? [],
  )

  const action = useJulAction()
  const references = useJulReferences(customerId, Boolean(customerId))

  const stos = useJulStos(
    customerId,
    selected?.referenceDocument ?? '',
    selected?.incoterm1 === 'FRC',
  )

  const lookup = useJulDocumentLookup()
  const minimum = isMulti ? 2 : 1

  async function loadDocument(reference: string, sto?: string) {
    setError(null)
    setSelected(null)
    setFetchingDocument(true)

    try {
      const document = await lookup.mutateAsync({
        customerId,
        reference,
        sto,
      })

      setSelected(document)

      setVariant(document.incoterm1 === 'FRC' ? 'FRC_TO_LCO' : 'LCO')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setFetchingDocument(false)
    }
  }

  // An opened single-DO draft shows its DO again, so more trucks can be added to it.
  useEffect(() => {
    if (autoLoaded.current || !first || !customerId || initial?.isMulti) return

    autoLoaded.current = true
    void loadDocument(first.referenceDocument, first.stoNumber ?? undefined)
  })

  const blocked = !selected
    ? null
    : !selected.paid
      ? 'The down payment of this DO is insufficient.'
      : lines.length >= 50
        ? 'A registration holds at most 50 trucks.'
        : variant !== 'LCO' && !selected.stoNumber
          ? 'Choose the related STO first.'
          : isMulti && variant !== 'LCO'
            ? 'A multi-DO trip takes LCO delivery orders only.'
            : isMulti && lines.some((item) => item.sapPlant && item.sapPlant !== selected.sapPlant)
              ? 'Every DO on a trip must be from the same plant.'
              : null

  const onTrip = Boolean(
    isMulti && selected && lines.some((item) => item.reference === selected.referenceDocument),
  )

  function addLine() {
    if (!selected || blocked || onTrip) return

    setLines((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        documentId: selected.id,
        variant,
        stoNumber: selected.stoNumber ?? undefined,
        reference: selected.referenceDocument,
        description: selected.description,
        uom: selected.uom,
        sapPlant: selected.sapPlant,
        available: selected.availableQuantity,
        quantity: '',
        loadingDate: current.at(-1)?.loadingDate ?? tomorrow(),
        driverLicenseNumber: isMulti ? current[0]?.driverLicenseNumber : undefined,
        vehiclePlateNumber: isMulti ? current[0]?.vehiclePlateNumber : undefined,
        remark: isMulti ? current[0]?.remark : undefined,
        mediaTransport:
          current.at(-1)?.mediaTransport ??
          (selected.transportModes[0]?.code as EditableLine['mediaTransport']),
        modes: selected.transportModes,
      },
    ])

    if (isMulti) {
      setSelected(null)
      setReferenceText('')
    }
  }

  async function save(submit: boolean) {
    setError(null)

    try {
      const data: JulDraftInput = {
        customerId,
        isMulti,
        version: initial?.version,
        lines: lines.map(
          ({
            id,
            documentId,
            variant,
            stoNumber,
            quantity,
            loadingDate,
            driverLicenseNumber,
            vehiclePlateNumber,
            mediaTransport,
            remark,
          }) => ({
            id,
            documentId,
            variant,
            stoNumber,
            quantity,
            loadingDate,
            driverLicenseNumber,
            vehiclePlateNumber,
            mediaTransport,
            remark,
          }),
        ),
      }

      let saved = await action.mutateAsync({
        path: initial ? '/' + initial.id : '',
        method: initial ? 'PUT' : 'POST',
        data,
      })

      if (submit) {
        try {
          saved = await action.mutateAsync({
            path: '/' + saved.id + '/submit',
            data: { version: saved.version },
          })
        } catch (err) {
          navigate('/jul/' + saved.id, {
            replace: true,
            state: {
              error: getErrorMessage(err),
            },
          })

          return
        }
      }

      navigate('/jul/' + saved.id, { replace: true })
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  if (initial && initial.status !== 'DRAFT')
    return (
      <ErrorState
        message="Only drafts can be edited."
        onRetry={() => navigate('/jul/' + initial.id)}
      />
    )

  const filled = (pick: (line: EditableLine) => unknown) =>
    lines.length > 0 && lines.every((line) => Boolean(pick(line)))

  const checklist: JulChecklistItem[] = [
    {
      label: isMulti ? 'At least 2 DOs on the trip' : 'At least 1 truck',
      done: lines.length >= minimum,
    },
    {
      label: isMulti ? 'Quantity for every DO' : 'Quantity for every truck',
      done: filled((line) => quantityUnits(line.quantity || '0') > 0n),
    },
    {
      label: 'Loading date',
      done: filled((line) => line.loadingDate),
    },
    {
      label: 'Driver licence',
      done: filled((line) => line.driverLicenseNumber?.trim()),
    },
    {
      label: 'Vehicle plate',
      done: filled((line) => line.vehiclePlateNumber?.trim()),
    },
  ]

  const totals = [...new Set(lines.map((line) => line.uom))].map(
    (uom) =>
      `${unitsText(
        lines
          .filter((line) => line.uom === uom)
          .reduce((sum, line) => sum + quantityUnits(line.quantity || '0'), 0n),
      )} ${uom}`,
  )

  const customer = config.customers.find((row) => row.id === customerId)

  const choices = (references.data ?? []).filter(
    (ref) => !isMulti || !lines.some((line) => line.reference === ref),
  )

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault()
        void save(true)
      }}
    >
      <PageHeader
        title={initial ? `Edit ${initial.number}` : 'New JUL registration'}
        subtitle="Pick a delivery order, add a truck for each vehicle that will load, then submit."
        action={
          <Button variant="ghost" onClick={() => navigate(initial ? '/jul/' + initial.id : '/jul')}>
            <ArrowLeft className="size-4" />
            Back
          </Button>
        }
      />
      <fieldset
        disabled={action.isPending}
        className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
      >
        <div className="min-w-0 space-y-6">
          <FormSection
            step="1"
            title="Delivery order"
            description="Choose how the trucks load, then the DO. Its open quantity is checked in SAP."
          >
            <div className="space-y-5">
              <div
                role="radiogroup"
                aria-label="Registration mode"
                className="grid gap-3 sm:grid-cols-2"
              >
                {MODES.map((mode) => {
                  const checked = mode.multi === isMulti

                  return (
                    <button
                      key={mode.label}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      disabled={Boolean(initial) || lines.length > 0}
                      onClick={() => setIsMulti(mode.multi)}
                      className={`rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed ${
                        checked
                          ? 'border-brand-600 bg-brand-50/60 ring-1 ring-brand-600'
                          : 'border-stone-200 hover:bg-stone-50 disabled:opacity-60'
                      }`}
                    >
                      <p className="font-medium text-stone-900">{mode.label}</p>
                      <p className="mt-0.5 text-sm text-stone-500">{mode.description}</p>
                    </button>
                  )
                })}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {isInternal && (
                  <Field label="Customer" required>
                    <Select
                      value={customerId}
                      disabled={Boolean(initial) || lines.length > 0}
                      onChange={(event) => {
                        setCustomerId(event.target.value)
                        setSelected(null)
                        setReferenceText('')
                      }}
                    >
                      <option value="">Choose a customer</option>
                      {config.customers.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name} · {row.username}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field
                  label="Delivery order"
                  hint={
                    isMulti && lines.length
                      ? 'Pick the next DO of the same plant to add it to the trip.'
                      : undefined
                  }
                >
                  <Combobox
                    value={referenceText}
                    disabled={!customerId || references.isLoading}
                    isLoading={references.isLoading || fetchingDocument}
                    placeholder={
                      !customerId
                        ? 'Choose a customer first'
                        : references.isLoading
                          ? 'Loading delivery orders…'
                          : 'Search a delivery order number'
                    }
                    filterOptions
                    emptyMessage={
                      !references.data?.length
                        ? 'No delivery orders available.'
                        : choices.length
                          ? 'No delivery order matches.'
                          : 'Every delivery order is already on the trip.'
                    }
                    options={choices.map((ref) => ({
                      value: ref,
                      label: ref,
                    }))}
                    onInputChange={(value) => {
                      setReferenceText(value)
                      setSelected(null)
                    }}
                    onSelect={(option) => {
                      setReferenceText(option.value)
                      void loadDocument(option.value)
                    }}
                  />
                </Field>
              </div>
              {references.isError && <FormError message={getErrorMessage(references.error)} />}
              {fetchingDocument && (
                <div className="space-y-3 rounded-xl border border-stone-200 p-4">
                  <Skeleton
                    style={{
                      height: '1rem',
                      width: '40%',
                    }}
                  />
                  <Skeleton style={{ height: '4rem' }} />
                </div>
              )}
              {selected && (
                <div className="space-y-4 rounded-xl border border-stone-200 bg-stone-50/50 p-4">
                  <JulDocumentDetails
                    document={selected}
                    allocated={lines
                      .filter((line) => line.reference === selected.referenceDocument)
                      .map((line) => line.quantity)}
                  />
                  {selected.incoterm1 === 'FRC' && (
                    <Field
                      label="Related STO"
                      hint="FRC delivery orders load as LCO through this STO."
                    >
                      <Combobox
                        value={selected.stoNumber ?? ''}
                        disabled={stos.isLoading}
                        isLoading={stos.isLoading}
                        placeholder={stos.isLoading ? 'Loading STOs…' : 'Choose an STO'}
                        readOnly
                        emptyMessage="No STO available for this delivery order."
                        options={(stos.data ?? []).map((value) => ({
                          value,
                          label: value,
                        }))}
                        onInputChange={() => undefined}
                        onSelect={(option) =>
                          void loadDocument(selected.referenceDocument, option.value)
                        }
                      />
                    </Field>
                  )}
                  <div className="flex flex-wrap items-center gap-3 border-t border-stone-200 pt-4">
                    <Button
                      variant="secondary"
                      icon={<Plus className="size-4" />}
                      disabled={Boolean(blocked) || onTrip}
                      onClick={addLine}
                    >
                      {isMulti ? 'Add this DO to the trip' : 'Add a truck for this DO'}
                    </Button>
                    {blocked && <p className="text-sm text-rose-700">{blocked}</p>}
                    {onTrip && (
                      <p className="text-sm text-stone-600">
                        Already on the trip. Pick another DO of the same plant.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </FormSection>

          <FormSection
            step="2"
            title={isMulti ? 'Truck for this trip' : 'Trucks'}
            description={
              isMulti
                ? 'One truck and driver carry every DO; set the quantity per DO.'
                : 'One card per truck. Each truck gets its own QR pass once its loading note is ready.'
            }
          >
            {lines.length === 0 ? (
              <p className="rounded-xl border border-dashed border-stone-300 px-6 py-10 text-center text-sm text-stone-500">
                {isMulti
                  ? 'Add at least two DOs of the same plant in step 1.'
                  : 'Choose a delivery order in step 1, then add a truck for it.'}
              </p>
            ) : isMulti ? (
              <JulLineEditor
                line={lines[0]!}
                index={0}
                customerId={customerId}
                update={(next) =>
                  setLines((current) =>
                    current.map((item) => ({
                      ...item,
                      loadingDate: next.loadingDate,
                      mediaTransport: next.mediaTransport,
                      driverLicenseNumber: next.driverLicenseNumber,
                      vehiclePlateNumber: next.vehiclePlateNumber,
                      remark: next.remark,
                    })),
                  )
                }
                remove={() => setLines([])}
                multi={{
                  lines,
                  updateQuantity: (key, quantity) =>
                    setLines((current) =>
                      current.map((item) =>
                        item.key === key
                          ? {
                              ...item,
                              quantity,
                            }
                          : item,
                      ),
                    ),
                  removeLine: (key) =>
                    setLines((current) => current.filter((item) => item.key !== key)),
                }}
              />
            ) : (
              <div className="space-y-4">
                {lines.map((line, index) => (
                  <JulLineEditor
                    key={line.key}
                    line={line}
                    index={index}
                    customerId={customerId}
                    update={(next) =>
                      setLines((current) =>
                        current.map((item) => (item.key === line.key ? next : item)),
                      )
                    }
                    remove={() =>
                      setLines((current) => current.filter((item) => item.key !== line.key))
                    }
                  />
                ))}
                {selected && !blocked && (
                  <Button variant="ghost" icon={<Plus className="size-4" />} onClick={addLine}>
                    Add another truck for {selected.referenceDocument}
                  </Button>
                )}
              </div>
            )}
          </FormSection>
        </div>

        <aside className="lg:sticky lg:top-6">
          <Card>
            <CardHeader>
              <h2 className="font-semibold text-stone-900">Summary</h2>
              <p className="mt-1 text-sm text-stone-500">
                {checklist.filter((item) => item.done).length} of {checklist.length} ready to submit
              </p>
            </CardHeader>
            <CardBody className="space-y-5">
              <dl className="space-y-3 text-sm">
                {isInternal && (
                  <div>
                    <dt className="text-xs text-stone-500">Customer</dt>
                    <dd className="mt-0.5 font-medium text-stone-900">{customer?.name ?? '—'}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs text-stone-500">{isMulti ? 'Trip' : 'Trucks'}</dt>
                  <dd className="mt-0.5 font-medium text-stone-900">
                    {isMulti
                      ? `1 truck · ${lines.length} DO${lines.length === 1 ? '' : 's'}`
                      : `${lines.length} truck${lines.length === 1 ? '' : 's'}`}
                  </dd>
                  {lines.length > 0 && (
                    <dd className="text-stone-500">
                      {[...new Set(lines.map((line) => line.reference))].join(', ')}
                    </dd>
                  )}
                </div>
                <div>
                  <dt className="text-xs text-stone-500">Total quantity</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-stone-900">
                    {totals.length ? totals.join(' · ') : '—'}
                  </dd>
                </div>
              </dl>
              <ul className="space-y-2 border-t border-stone-200 pt-4 text-sm">
                {checklist.map((item) => (
                  <li key={item.label} className="flex items-center gap-2">
                    {item.done ? (
                      <CheckCircle className="size-4 shrink-0 text-emerald-600" />
                    ) : (
                      <span className="size-4 shrink-0 rounded-full border-2 border-stone-300" />
                    )}
                    <span className={item.done ? 'text-stone-900' : 'text-stone-500'}>
                      {item.label}
                    </span>
                  </li>
                ))}
              </ul>
              <FormError message={error} />
              <div className="space-y-2">
                <Button
                  type="submit"
                  fullWidth
                  disabled={lines.length < minimum}
                  isLoading={action.isPending}
                >
                  Submit for review
                </Button>
                <Button
                  variant="secondary"
                  fullWidth
                  disabled={lines.length < minimum}
                  isLoading={action.isPending}
                  onClick={() => void save(false)}
                >
                  Save draft
                </Button>
              </div>
              <p className="text-xs text-stone-500">
                A draft can be saved with details missing. Submitting needs every item above.
              </p>
            </CardBody>
          </Card>
        </aside>
      </fieldset>
    </form>
  )
}

export default function EditJul() {
  const { id } = useParams()
  const config = useJulConfiguration()
  const request = useJulRequest(id)

  if (config.isPending || (id && request.isPending)) return <JulSkeleton view="form" />

  if (config.isError || (id && request.isError))
    return (
      <ErrorState
        message="Unable to load the JUL form."
        onRetry={() => {
          void config.refetch()
          void request.refetch()
        }}
      />
    )

  return <JulForm key={id ?? 'new'} config={config.data!} initial={request.data} />
}
