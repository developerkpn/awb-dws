import type { LoadingNoteList, LoadingNoteOption, TransactionTypeMaster } from '@awb/contracts'

const kg = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })

/** API messages carry no full stop; this adds one so another sentence can follow. */
export const asSentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`)

export function loadingNoteLabel(note: LoadingNoteOption) {
  return `${note.number} · plan ${kg(note.plannedKg)} kg`
}

/** Why a loading note cannot be used, or null while it is open. */
export function loadingNoteTaken(note: LoadingNoteOption) {
  if (note.isWeighed) return `already weighed in SAP (${kg(note.deliveredKg)} kg)`

  if (note.heldBy) return `already on ${note.heldBy.number} (${note.heldBy.plateNumber})`

  return null
}

/** Why the typed or picked loading note does not fit the SAP list of its DO, or null. */
export function loadingNoteProblem(list: LoadingNoteList | undefined, value: string | undefined) {
  if (!list || !value) return null

  const note = list.notes.find((entry) => entry.number === value)

  if (!note) return `${value} is not a loading note of SO ${list.salesDocument} in SAP`

  const taken = loadingNoteTaken(note)

  return taken ? `${value} is ${taken}` : null
}

/** Formats a PO number with its item (e.g. 1001025259/1), or null when there is no PO. */
export function poLabel(poNumber?: string | null, poItem?: string | null) {
  if (!poNumber) return null

  return poItem ? `${poNumber}/${poItem}` : poNumber
}

/** Shows PO alongside DO when the order carries a PO (BEL), or just the DO (JUL). */
export function poDoLabel(doNumber: string, poNumber?: string | null, poItem?: string | null) {
  const po = poLabel(poNumber, poItem)

  return po ? `PO ${po} · ${doNumber}` : doNumber
}

/** What a DO's transaction type asks for; a sale (JUL) always carries a loading note. */
export function transactionRule(types: TransactionTypeMaster[] | undefined, code?: string) {
  const upper = code?.toUpperCase() ?? ''
  const row = types?.find((type) => type.code === upper)

  return {
    requiresLoadingNote: upper === 'JUL' || !!row?.requiresLoadingNote,
    requiresTanker: !!row?.requiresTanker,
  }
}
