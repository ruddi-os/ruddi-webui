// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { en } from './en.ts'
import { fi } from './fi.ts'
import { createFormatters } from './format.ts'

/** Flattens a catalog to "path → value" so two catalogs can be compared. */
function flatten(value: unknown, prefix = ''): Map<string, unknown> {
  const out = new Map<string, unknown>()
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      for (const [k, v] of flatten(child, prefix ? `${prefix}.${key}` : key)) out.set(k, v)
    }
  } else {
    out.set(prefix, value)
  }
  return out
}

describe('message catalogs', () => {
  const english = flatten(en)
  const finnish = flatten(fi)

  it('have the same keys', () => {
    expect([...finnish.keys()].sort()).toEqual([...english.keys()].sort())
  })

  it('have no empty strings', () => {
    for (const [key, value] of [...english, ...finnish]) {
      if (typeof value === 'string') expect(value.trim(), key).not.toBe('')
    }
  })

  it('use the same kind of value (text or function) for each key', () => {
    for (const [key, value] of english) {
      expect(typeof finnish.get(key), key).toBe(typeof value)
    }
  })
})

describe('formatters', () => {
  it('formats numbers per locale', () => {
    expect(createFormatters('en').number(1234567)).toBe('1,234,567')
    expect(createFormatters('fi').number(1234567)).toBe('1\u00a0234\u00a0567')
  })

  it('formats bytes and durations', () => {
    const fmt = createFormatters('en')
    expect(fmt.bytes(1_073_741_824)).toBe('1 GB')
    expect(fmt.bytes(512)).toBe('512 B')
    expect(fmt.duration(3 * 86_400 + 4 * 3600 + 17 * 60)).toBe('3d 4h 17m')
    expect(fmt.span(86_400)).toBe('1 day')
    expect(fmt.span(5400)).toBe('90 minutes')
    expect(fmt.span(90)).toBe('90 seconds')
    expect(fmt.span(0)).toBe('0 seconds')
    expect(createFormatters('fi').span(3600)).toBe('1 tunti')
  })

  it('keeps small numbers exact and compacts big ones', () => {
    const fmt = createFormatters('en')
    expect(fmt.compact(9_999)).toBe('9,999')
    expect(fmt.compact(214_870)).toBe('214.9K')
  })
})
