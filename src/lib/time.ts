// SPDX-License-Identifier: AGPL-3.0-or-later
// Times for the Time page: the device's clock in its own time zone, and the
// value a datetime-local input takes.

/** The device's time `elapsedMs` after it said `iso`, in its own time zone. */
export function deviceTime(iso: string, timeZone: string, locale: string, elapsedMs: number) {
  const at = new Date(Date.parse(iso) + Math.max(0, elapsedMs))
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'medium' }
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(at)
  } catch {
    // A zone this browser doesn't know: show UTC and say so.
    return `${new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(at)} UTC`
  }
}

/** 2026-12-28T17:40:05 in the browser's time zone, for <input type="datetime-local">. */
export function localInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  )
}
