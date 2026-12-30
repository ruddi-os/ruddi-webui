// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Accepts only same-origin paths for the post-login redirect, so a crafted link
 * like /login?redirect=https://evil.example can't send the user elsewhere.
 */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return undefined
  for (const char of value) {
    if (char.charCodeAt(0) < 0x20) return undefined
  }
  if (value === '/login' || value.startsWith('/login?')) return undefined
  return value
}
