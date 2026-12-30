// SPDX-License-Identifier: AGPL-3.0-or-later
import { createContext, useContext } from 'react'
import type { Formatters } from './format.ts'
import type { Locale, Messages } from './types.ts'

export interface I18n {
  locale: Locale
  t: Messages
  fmt: Formatters
  setLocale: (locale: Locale) => void
}

export const I18nContext = createContext<I18n | null>(null)

export function useI18n(): I18n {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside <I18nProvider>')
  return value
}
