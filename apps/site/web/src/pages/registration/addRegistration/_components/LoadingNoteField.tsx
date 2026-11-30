import { useWatch } from 'react-hook-form'
import { useLoadingNotes } from '@/hooks/registration'
import { Field, Input, Select } from '@/ui/Field'
import { RefreshCw } from '@/ui/icons'
import type { LoadingNoteFieldProps } from '@/types/registration'
import { getErrorMessage } from '@/utils/errorHandler'
import {
  asSentence,
  loadingNoteLabel,
  loadingNoteProblem,
  loadingNoteTaken,
} from '@/utils/registration'

const pick = {
  shouldDirty: true,
  shouldValidate: true,
} as const

const linkClass =
  'inline-flex items-center gap-1 font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-700 disabled:cursor-wait disabled:opacity-60'

/** The loading note of a JUL DO, picked from SAP; typed by hand only while SAP cannot list them. */
export function LoadingNoteField({ form, index, doNumber }: LoadingNoteFieldProps) {
  const name = `dos.${index}.loadingNoteNumber` as const
  const notes = useLoadingNotes(doNumber)
  const list = notes.data

  const value =
    useWatch({
      control: form.control,
      name,
    }) ?? ''

  const error = form.formState.errors.dos?.[index]?.loadingNoteNumber?.message

  const reload = (text: string) => (
    <button
      type="button"
      className={linkClass}
      disabled={notes.isFetching}
      onClick={() => void notes.refetch()}
    >
      <RefreshCw className="size-3.5" />
      {notes.isFetching ? 'Asking SAP…' : text}
    </button>
  )

  if (notes.isError && !list) {
    return (
      <div className="space-y-1.5">
        <Field label="SAP loading note" required error={error}>
          <Input {...form.register(name)} placeholder="Type the loading note number" />
        </Field>
        <p className="text-xs text-amber-800">
          {asSentence(getErrorMessage(notes.error, 'SAP loading notes could not be loaded'))} Type
          the number from the driver&apos;s papers, or {reload('try SAP again')}.
        </p>
      </div>
    )
  }

  const open = list?.notes.filter((note) => note.isAvailable).length ?? 0
  const known = list?.notes.some((note) => note.number === value) ?? false

  return (
    <div className="space-y-1.5">
      <Field
        label="SAP loading note"
        required
        error={error ?? loadingNoteProblem(list, value) ?? undefined}
      >
        <Select
          name={name}
          value={value}
          disabled={!list}
          onChange={(event) => form.setValue(name, event.target.value, pick)}
        >
          {list ? (
            <>
              <option value="">
                {open ? 'Choose a loading note' : 'No open loading note on this DO'}
              </option>
              {value && !known && <option value={value}>{value} · not in SAP</option>}
              {list.notes.map((note) => {
                const taken = loadingNoteTaken(note)

                return (
                  <option key={note.number} value={note.number} disabled={!!taken}>
                    {loadingNoteLabel(note)}
                    {taken ? ` — ${taken}` : ''}
                  </option>
                )
              })}
            </>
          ) : (
            <option value={value}>Loading the loading notes from SAP…</option>
          )}
        </Select>
      </Field>
      {list && (
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-amber-800">
          <span>
            SO {list.salesDocument} · {open} of {list.notes.length} open in SAP
          </span>
          {reload('Reload')}
          {notes.isError && (
            <span>
              ({asSentence(getErrorMessage(notes.error, 'Reload failed'))} The list may be old.)
            </span>
          )}
        </p>
      )}
    </div>
  )
}
