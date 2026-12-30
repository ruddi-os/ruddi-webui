// SPDX-License-Identifier: AGPL-3.0-or-later
// Locale-aware formatting with the browser's Intl APIs (no extra library).
import type { Locale } from './types.ts'

export interface Formatters {
  number: (value: number) => string
  compact: (value: number) => string
  percent: (value: number, fractionDigits?: number) => string
  bytes: (value: number) => string
  dateTime: (iso: string) => string
  /** A calendar day such as 2026-12-28, the same in every time zone. */
  day: (date: string) => string
  time: (iso: string) => string
  hour: (iso: string) => string
  relative: (iso: string, now?: number) => string
  duration: (seconds: number) => string
  /** A setting in seconds, in the largest unit that divides it: "1 hour", "90 seconds". */
  span: (seconds: number) => string
  ms: (value: number) => string
  celsius: (value: number) => string
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const
const SPANS = [
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
] as const

export function createFormatters(locale: Locale): Formatters {
  const num = new Intl.NumberFormat(locale)
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
  const time = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const hour = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
  const rel = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const oneDecimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const celsius = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'celsius',
    maximumFractionDigits: 1,
  })
  const milliseconds = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'millisecond',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  })

  return {
    number: (v) => num.format(v),
    compact: (v) => (Math.abs(v) < 10_000 ? num.format(v) : compact.format(v)),
    percent: (v, fractionDigits = 1) =>
      new Intl.NumberFormat(locale, {
        style: 'percent',
        maximumFractionDigits: fractionDigits,
      }).format(v / 100),
    bytes: (v) => {
      let value = v
      let unit = 0
      while (value >= 1024 && unit < UNITS.length - 1) {
        value /= 1024
        unit += 1
      }
      return `${oneDecimal.format(value)} ${UNITS[unit] ?? 'B'}`
    },
    dateTime: (iso) => dateTime.format(new Date(iso)),
    day: (date) => day.format(new Date(`${date.slice(0, 10)}T00:00:00Z`)),
    time: (iso) => time.format(new Date(iso)),
    hour: (iso) => hour.format(new Date(iso)),
    relative: (iso, now = Date.now()) => {
      const seconds = Math.round((new Date(iso).getTime() - now) / 1000)
      const abs = Math.abs(seconds)
      if (abs < 60) return rel.format(seconds, 'second')
      if (abs < 3600) return rel.format(Math.round(seconds / 60), 'minute')
      if (abs < 86_400) return rel.format(Math.round(seconds / 3600), 'hour')
      return rel.format(Math.round(seconds / 86_400), 'day')
    },
    duration: (s) => {
      const d = Math.floor(s / 86_400)
      const h = Math.floor((s % 86_400) / 3600)
      const m = Math.floor((s % 3600) / 60)
      const parts: string[] = []
      const unit = (value: number, u: 'day' | 'hour' | 'minute') =>
        new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(
          value,
        )
      if (d) parts.push(unit(d, 'day'))
      if (h || d) parts.push(unit(h, 'hour'))
      parts.push(unit(m, 'minute'))
      return parts.join(' ')
    },
    span: (s) => {
      const [unit, size] = SPANS.find(([, n]) => s % n === 0 && s >= n) ?? ['second', 1]
      return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(
        s / size,
      )
    },
    ms: (v) => milliseconds.format(v),
    celsius: (v) => celsius.format(v),
  }
}
