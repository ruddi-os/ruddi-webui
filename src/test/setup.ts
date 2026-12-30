// SPDX-License-Identifier: AGPL-3.0-or-later
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

// jsdom lacks matchMedia; the theme code only needs it not to throw.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }),
})

// The router resolves navigations asynchronously, outside React Testing Library's
// act() scope. Tests wait for the result with findBy*, so these warnings are noise.
const consoleError = console.error.bind(console)
console.error = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && args[0].includes('not wrapped in act(')) return
  consoleError(...args)
}

// jsdom doesn't implement scrollTo, which the router's scroll restoration calls.
window.scrollTo = () => undefined

// axe-core probes canvas support for icon-font checks; jsdom has no canvas.
HTMLCanvasElement.prototype.getContext = () => null
