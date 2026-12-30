// SPDX-License-Identifier: AGPL-3.0-or-later
// Validation for query-log filters kept in the URL (typed search params).
import type { QueryLogFilters } from '../api/queries.ts'

export const QTYPES = ['A', 'AAAA', 'CNAME', 'HTTPS', 'MX', 'PTR', 'SRV', 'SVCB', 'TXT'] as const

const text = (value: unknown, max: number): string | undefined => {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const trimmed = String(value).trim().slice(0, max)
  return trimmed === '' ? undefined : trimmed
}

/** A time in the address, as the device wants it; anything else is dropped. */
const time = (value: unknown): string | undefined => {
  const raw = text(value, 40)
  if (raw === undefined) return undefined
  const ms = Date.parse(raw)
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString()
}

export function parseQueryLogSearch(search: Record<string, unknown>): QueryLogFilters {
  const status = search.status
  const qtype = text(search.qtype, 16)?.toUpperCase()
  return {
    domain: text(search.domain, 255)?.toLowerCase(),
    client: text(search.client, 255),
    status: status === 'allowed' || status === 'blocked' ? status : undefined,
    qtype: qtype && (QTYPES as readonly string[]).includes(qtype) ? qtype : undefined,
    list: text(search.list, 64),
    from: time(search.from),
    to: time(search.to),
  }
}
