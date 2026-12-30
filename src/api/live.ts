// SPDX-License-Identifier: AGPL-3.0-or-later
// The live query log: server-sent events of the type `query`. The source is
// swappable so the demo and the tests can feed it from the in-browser mock.
import type { QueryLogFilters } from './queries.ts'
import type { LiveHandlers, LiveSource, QueryLogEntry } from './types.ts'

const eventSource: LiveSource = (url, handlers) => {
  // An EventSource connects again by itself, with Last-Event-ID, when the device
  // ends the stream after ten minutes; a refusal (signed out, too many) closes it.
  const events = new EventSource(url)
  events.addEventListener('open', () => {
    handlers.onState('open')
  })
  events.addEventListener('query', (event: MessageEvent<string>) => {
    try {
      handlers.onEntry(JSON.parse(event.data) as QueryLogEntry)
    } catch {
      // A broken event is skipped; the log has it.
    }
  })
  events.addEventListener('error', () => {
    handlers.onState(events.readyState === EventSource.CLOSED ? 'closed' : 'connecting')
  })
  return () => {
    events.close()
  }
}

let source: LiveSource = eventSource
export function setLiveSource(next: LiveSource): void {
  source = next
}

const FILTERS = ['client', 'domain', 'status', 'qtype', 'list'] as const

/** New entries after `after` that match the filters; the time filters don't apply. */
export function watchQueries(
  filters: QueryLogFilters,
  after: string | undefined,
  handlers: LiveHandlers,
): () => void {
  const params = new URLSearchParams()
  for (const key of FILTERS) {
    const value = filters[key]
    if (value) params.set(key, value)
  }
  if (after) params.set('after', after)
  const query = params.toString()
  return source(`/api/v1/queries/live${query ? `?${query}` : ''}`, handlers)
}
