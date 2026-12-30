// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { en } from './en.ts'
import { fi } from './fi.ts'
import { createFormatters } from './format.ts'
import { I18nContext, type I18n } from './context.ts'
import type { Locale, Messages } from './types.ts'
import { writePreference } from '../lib/preferences.ts'
import { detectLocale } from './detect.ts'

const catalogs: Record<Locale, Messages> = { en, fi }

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Locale }) {
  const [locale, setLocaleState] = useState<Locale>(() => initial ?? detectLocale())

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const value = useMemo<I18n>(
    () => ({
      locale,
      t: catalogs[locale],
      fmt: createFormatters(locale),
      setLocale: (next) => {
        writePreference('locale', next)
        setLocaleState(next)
      },
    }),
    [locale],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
