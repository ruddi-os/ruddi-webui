// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'react'
import { watchQueries } from '../api/live.ts'
import type { QueryLogFilters } from '../api/queries.ts'
import type { LiveStreamState, QueryLogEntry } from '../api/types.ts'

/** Live entries kept on the page; the log has the rest. */
const MAX_LIVE = 1000

export type LiveState = 'off' | 'paused' | LiveStreamState

/**
 * New queries as they come, newest first, after `newestId`. The device allows only a
 * few live logs at a time, so the stream closes while the tab is hidden and goes on
 * from the newest entry when it shows again.
 */
export function useLiveQueries(
  filters: QueryLogFilters,
  on: boolean,
  newestId: string | undefined,
  ready: boolean,
) {
  const [entries, setEntries] = useState<QueryLogEntry[]>([])
  const [stream, setStream] = useState<LiveStreamState>('connecting')
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden')
  const [round, setRound] = useState(0)
  // Other filters, or turning it on again, start a new list.
  const key = JSON.stringify(filters)
  const [started, setStarted] = useState({ key, on, generation: 0 })
  if (started.key !== key || started.on !== on) {
    setStarted({ key, on, generation: started.generation + 1 })
    setEntries([])
    setStream('connecting')
  }
  // The newest entry this list has, to go on from after the tab was hidden.
  const newest = useRef<{ generation: number; id: string } | null>(null)
  const generation = started.generation

  useEffect(() => {
    const follow = () => {
      setVisible(document.visibilityState !== 'hidden')
    }
    document.addEventListener('visibilitychange', follow)
    return () => {
      document.removeEventListener('visibilitychange', follow)
    }
  }, [])

  useEffect(() => {
    if (!on || !visible || !ready) return
    const after = newest.current?.generation === generation ? newest.current.id : newestId
    return watchQueries(JSON.parse(key) as QueryLogFilters, after, {
      onEntry: (entry) => {
        newest.current = { generation, id: entry.id }
        setEntries((list) => [entry, ...list].slice(0, MAX_LIVE))
      },
      onState: setStream,
    })
  }, [on, visible, ready, key, generation, newestId, round])

  const state: LiveState = !on ? 'off' : !visible ? 'paused' : stream
  return {
    entries,
    state,
    /** Connects again after the stream gave up. */
    retry: () => {
      setStream('connecting')
      setRound((n) => n + 1)
    },
  }
}
