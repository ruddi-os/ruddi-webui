// SPDX-License-Identifier: AGPL-3.0-or-later
// UI preferences kept in localStorage. Nothing secret is ever stored here: the
// session lives in an HttpOnly cookie that scripts can't read.
type Key = 'locale' | 'theme'
const PREFIX = 'ruddi.'

export function readPreference(key: Key): string | null {
  try {
    return localStorage.getItem(PREFIX + key)
  } catch {
    return null
  }
}

export function writePreference(key: Key, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key)
    else localStorage.setItem(PREFIX + key, value)
  } catch {
    // Private mode or storage disabled: the preference lasts for this page only.
  }
}
