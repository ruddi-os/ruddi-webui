// SPDX-License-Identifier: AGPL-3.0-or-later
import { readPreference } from '../lib/preferences.ts'
import type { Locale } from './types.ts'

/** The saved language, else the browser's first supported one, else English. */
export function detectLocale(): Locale {
  const saved = readPreference('locale')
  if (saved === 'en' || saved === 'fi') return saved
  const preferred = typeof navigator === 'undefined' ? [] : navigator.languages
  for (const tag of preferred) {
    const base = tag.toLowerCase().split('-')[0]
    if (base === 'fi' || base === 'en') return base
  }
  return 'en'
}
