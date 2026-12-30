import { Fragment, type ReactNode } from 'react'
import { t, type TextKey } from '@awb/i18n'

/** t() for a sentence with elements in it, such as a name in bold. */
export function rich(key: TextKey, parts: Record<string, ReactNode>) {
  return t(key)
    .split(/\{(\w+)\}/)
    .map((piece, index) => (
      <Fragment key={index}>{index % 2 ? (parts[piece] ?? `{${piece}}`) : piece}</Fragment>
    ))
}
