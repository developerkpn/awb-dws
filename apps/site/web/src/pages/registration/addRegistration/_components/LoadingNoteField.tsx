import { t } from '@awb/i18n'
import { rich } from '@awb/ui'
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
      {notes.isFetching ? t('registration.asking_sap') : text}
    </button>
  )

  if (notes.isError && !list) {
    return (
      <div className="space-y-1.5">
        <Field label={t('registration.sap_loading_note')} required error={error}>
          <Input
            {...form.register(name)}
            placeholder={t('registration.type_the_loading_note_number')}
          />
        </Field>
        <p className="text-xs text-amber-800">
          {asSentence(getErrorMessage(notes.error, t('registration.sap_loading_notes_could_not')))}{' '}
          {rich('registration.type_from_papers', {
            retry: reload(t('registration.try_sap_again')),
          })}
        </p>
      </div>
    )
  }

  const open = list?.notes.filter((note) => note.isAvailable).length ?? 0
  const known = list?.notes.some((note) => note.number === value) ?? false

  return (
    <div className="space-y-1.5">
      <Field
        label={t('registration.sap_loading_note')}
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
                {open
                  ? t('registration.choose_a_loading_note')
                  : t('registration.no_open_loading_note')}
              </option>
              {value && !known && (
                <option value={value}>{t('registration.not_in_sap', { number: value })}</option>
              )}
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
            <option value={value}>{t('registration.loading_the_loading_notes')}</option>
          )}
        </Select>
      </Field>
      {list && (
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-amber-800">
          <span>
            {t('registration.so_of_open_in_sap', {
              salesDocument: list.salesDocument,
              open,
              count: list.notes.length,
            })}
          </span>
          {reload(t('registration.reload'))}
          {notes.isError && (
            <span>
              ({asSentence(getErrorMessage(notes.error, t('registration.reload_failed')))}{' '}
              {t('registration.list_may_be_old')})
            </span>
          )}
        </p>
      )}
    </div>
  )
}
