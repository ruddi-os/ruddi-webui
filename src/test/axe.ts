// SPDX-License-Identifier: AGPL-3.0-or-later
import axe from 'axe-core'
import { expect } from 'vitest'

export async function expectNoAxeViolations(container: HTMLElement) {
  // jsdom can't compute colour contrast; that is checked with the design tokens.
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([])
}
