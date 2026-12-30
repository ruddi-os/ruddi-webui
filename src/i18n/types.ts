// SPDX-License-Identifier: AGPL-3.0-or-later
import type { en } from './en.ts'

/** Same shape as the English catalog, with plain string types instead of literals. */
type Widen<T> = T extends string
  ? string
  : T extends (...args: infer A) => string
    ? (...args: A) => string
    : { [K in keyof T]: Widen<T[K]> }

export type Messages = Widen<typeof en>
export type Locale = 'en' | 'fi'
export const LOCALES: readonly { id: Locale; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'fi', name: 'Suomi' },
]
