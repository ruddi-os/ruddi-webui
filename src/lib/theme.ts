// SPDX-License-Identifier: AGPL-3.0-or-later
import { readPreference, writePreference } from './preferences.ts'

export type ThemeChoice = 'system' | 'light' | 'dark'

export function readTheme(): ThemeChoice {
  const saved = readPreference('theme')
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** Applies the theme by setting data-theme on <html>; "system" follows the OS. */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement
  if (choice === 'system') delete root.dataset.theme
  else root.dataset.theme = choice
  writePreference('theme', choice === 'system' ? null : choice)
}
