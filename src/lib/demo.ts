// SPDX-License-Identifier: AGPL-3.0-or-later
// Hooks the demo build uses to drive its in-browser API. Pages call these and
// never import the mock itself, so production builds don't contain it.

/** The setup code the demo device accepts on its first-boot screen. */
export const DEMO_SETUP_CODE = '7KQ4-M2XP-9HDA'

interface DemoActions {
  resetSetup: () => void
}

let actions: DemoActions | null = null

/** Called once by main.tsx in the demo build. */
export function registerDemo(next: DemoActions) {
  actions = next
}

/** Makes the demo device new again, so its first-boot setup can be tried. */
export function demoResetSetup() {
  actions?.resetSetup()
}
