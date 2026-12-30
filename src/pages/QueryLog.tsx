// SPDX-License-Identifier: AGPL-3.0-or-later
// Query log: newest first, filtered and paged on the server (keyset pagination).
// Filters live in typed URL search params so a view can be bookmarked.
import { useEffect, useId, useMemo, useState } from 'react'
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, getRouteApi } from '@tanstack/react-router'
import { listsQuery, queryLogQuery, type QueryLogFilters } from '../api/queries.ts'
import type { QueryLogEntry, QueryStatus } from '../api/types.ts'
import { DataTable, type DataColumn } from '../components/DataTable.tsx'
import { DomainName } from '../components/DomainName.tsx'
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Loading,
  PageHeader,
  type Tone,
} from '../components/ui.tsx'
import { inputClass } from '../components/inputClass.ts'
import { useI18n } from '../i18n/context.ts'
import type { Messages } from '../i18n/types.ts'
import { cx } from '../lib/cx.ts'
import { QTYPES } from '../lib/search.ts'
import { blockReasonText } from '../lib/reasons.ts'
import { localInputValue } from '../lib/time.ts'
import { useLiveQueries, type LiveState } from '../lib/useLiveQueries.ts'
import styles from './pages.module.css'

const route = getRouteApi('/_app/queries')
const EMPTY: QueryLogEntry[] = []

const statusTone: Record<QueryStatus, Tone> = {
  forwarded: 'patina',
  cached: 'patina',
  local: 'neutral',
  blocked: 'blocked',
  rate_limited: 'warning',
}

/** An RFC 3339 time from the address, for a datetime-local input (to the minute). */
const inputTime = (iso: string | undefined) =>
  iso ? localInputValue(new Date(iso)).slice(0, 16) : ''

function liveText(state: LiveState, t: Messages): string | null {
  switch (state) {
    case 'off':
      return null
    case 'open':
      return t.queries.liveOn
    case 'connecting':
      return t.queries.liveConnecting
    case 'paused':
      return t.queries.livePaused
    case 'closed':
      return t.queries.liveStopped
  }
}

function reasonText(entry: QueryLogEntry, t: Messages): string | null {
  if (entry.reason) return blockReasonText(entry.reason, t)
  return entry.upstream ? t.queries.via(entry.upstream) : null
}

/** Text filter that updates the URL after the user stops typing. */
function useDebouncedFilter(key: 'domain' | 'client') {
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const current = search[key] ?? ''
  const [draft, setDraft] = useState(current)
  const [synced, setSynced] = useState(current)
  // Follow the URL when it changes from elsewhere (a link, back button, "clear").
  if (current !== synced) {
    setSynced(current)
    setDraft(current)
  }
  useEffect(() => {
    if (draft.trim() === current) return
    const timer = setTimeout(() => {
      void navigate({
        search: (prev) => ({ ...prev, [key]: draft.trim() || undefined }),
        replace: true,
      })
    }, 300)
    return () => {
      clearTimeout(timer)
    }
  }, [draft, current, key, navigate])
  return [draft, setDraft] as const
}

export function QueryLogPage() {
  const { t, fmt } = useI18n()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const [domain, setDomain] = useDebouncedFilter('domain')
  const [client, setClient] = useDebouncedFilter('client')
  const ids = {
    domain: useId(),
    client: useId(),
    status: useId(),
    qtype: useId(),
    list: useId(),
    from: useId(),
    to: useId(),
  }
  const lists = useQuery(listsQuery)

  const filters: QueryLogFilters = search
  const log = useInfiniteQuery({ ...queryLogQuery(filters), placeholderData: keepPreviousData })
  // The live log shows only new queries, so an end time rules it out.
  const [liveWanted, setLiveWanted] = useState(false)
  const liveOn = liveWanted && !search.to
  const live = useLiveQueries(
    filters,
    liveOn,
    log.data?.pages[0]?.items[0]?.id,
    log.data !== undefined && !log.isPlaceholderData,
  )
  const rows = useMemo(() => {
    const logged = log.data?.pages.flatMap((page) => page.items) ?? EMPTY
    if (live.entries.length === 0) return logged
    const seen = new Set(live.entries.map((e) => e.id))
    return [...live.entries, ...logged.filter((e) => !seen.has(e.id))]
  }, [log.data, live.entries])

  const columns = useMemo<DataColumn<QueryLogEntry>[]>(
    () => [
      {
        id: 'time',
        header: t.queries.columns.time,
        cell: (e) => (
          <time dateTime={e.time} title={fmt.dateTime(e.time)} className={styles.nowrap}>
            {fmt.time(e.time)}
          </time>
        ),
      },
      {
        id: 'client',
        header: t.queries.columns.client,
        cell: (e) => (
          <span className={styles.cellStack}>
            <Link
              to="/queries"
              search={(prev) => ({ ...prev, client: e.client.ip })}
              className={cx(styles.cellLink, styles.nameCell)}
            >
              <DomainName name={e.client.name ?? e.client.ip} />
            </Link>
            {e.client.name ? <span>{e.client.ip}</span> : null}
          </span>
        ),
      },
      {
        id: 'domain',
        header: t.queries.columns.domain,
        cell: (e) => (
          <Link
            to="/queries"
            search={(prev) => ({ ...prev, domain: e.qname })}
            className={cx(styles.cellLink, styles.mono, styles.domainCell)}
          >
            <DomainName name={e.qname} />
          </Link>
        ),
      },
      { id: 'type', header: t.queries.columns.type, cell: (e) => e.qtype },
      {
        id: 'status',
        header: t.queries.columns.status,
        cell: (e) => <Badge tone={statusTone[e.status]}>{t.queries.statuses[e.status]}</Badge>,
      },
      {
        id: 'reason',
        header: t.queries.columns.reason,
        cell: (e) => (
          <span className={cx(styles.small, styles.muted)}>
            {reasonText(e, t)}
            {e.status === 'blocked' && e.reason?.kind !== 'rate_limit' ? (
              <>
                {' '}
                <Link to="/tools" search={{ explain: e.qname }} aria-label={t.queries.why(e.qname)}>
                  {t.queries.whyShort}
                </Link>
              </>
            ) : null}
          </span>
        ),
      },
      {
        id: 'latency',
        header: t.queries.columns.latency,
        align: 'end',
        priority: 'low',
        cell: (e) => (e.latencyMs === null ? '–' : fmt.ms(e.latencyMs)),
      },
      {
        id: 'dnssec',
        header: t.queries.columns.dnssec,
        priority: 'low',
        cell: (e) => t.queries.dnssec[e.dnssec],
      },
    ],
    [t, fmt],
  )

  const setSelect = (key: 'status' | 'qtype' | 'list', value: string) => {
    void navigate({
      search: (prev) => ({ ...prev, [key]: value === '' ? undefined : value }),
      replace: true,
    })
  }
  const setTime = (key: 'from' | 'to', value: string) => {
    const ms = value ? Date.parse(value) : Number.NaN
    void navigate({
      search: (prev) => ({
        ...prev,
        [key]: Number.isNaN(ms) ? undefined : new Date(ms).toISOString(),
      }),
      replace: true,
    })
  }
  const hasFilters = Boolean(
    search.domain ??
    search.client ??
    search.status ??
    search.qtype ??
    search.list ??
    search.from ??
    search.to,
  )
  const liveStatus = liveText(live.state, t)

  return (
    <div className={styles.stack}>
      <PageHeader title={t.queries.title} subtitle={t.queries.subtitle} />

      <Card>
        <form
          role="search"
          aria-label={t.queries.filters}
          onSubmit={(event) => {
            event.preventDefault()
          }}
        >
          <fieldset className={styles.filters}>
            <legend className="sr-only">{t.queries.filters}</legend>
            <Field label={t.queries.domain} htmlFor={ids.domain}>
              <input
                id={ids.domain}
                className={inputClass}
                type="search"
                autoComplete="off"
                spellCheck={false}
                value={domain}
                onChange={(event) => {
                  setDomain(event.target.value)
                }}
              />
            </Field>
            <Field label={t.queries.client} htmlFor={ids.client}>
              <input
                id={ids.client}
                className={inputClass}
                type="search"
                autoComplete="off"
                spellCheck={false}
                placeholder={t.queries.clientHint}
                value={client}
                onChange={(event) => {
                  setClient(event.target.value)
                }}
              />
            </Field>
            <Field label={t.queries.status} htmlFor={ids.status}>
              <select
                id={ids.status}
                className={inputClass}
                value={search.status ?? ''}
                onChange={(event) => {
                  setSelect('status', event.target.value)
                }}
              >
                <option value="">{t.queries.all}</option>
                <option value="allowed">{t.queries.allowed}</option>
                <option value="blocked">{t.queries.blocked}</option>
              </select>
            </Field>
            <Field label={t.queries.type} htmlFor={ids.qtype}>
              <select
                id={ids.qtype}
                className={inputClass}
                value={search.qtype ?? ''}
                onChange={(event) => {
                  setSelect('qtype', event.target.value)
                }}
              >
                <option value="">{t.queries.anyType}</option>
                {QTYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t.queries.list} htmlFor={ids.list}>
              <select
                id={ids.list}
                className={inputClass}
                value={search.list ?? ''}
                onChange={(event) => {
                  setSelect('list', event.target.value)
                }}
              >
                <option value="">{t.queries.anyList}</option>
                {/* A list that is gone still filters by the id in the address. */}
                {search.list && !lists.data?.items.some((l) => l.id === search.list) ? (
                  <option value={search.list}>{search.list}</option>
                ) : null}
                {lists.data?.items.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t.queries.from} htmlFor={ids.from}>
              <input
                id={ids.from}
                className={inputClass}
                type="datetime-local"
                value={inputTime(search.from)}
                onChange={(event) => {
                  setTime('from', event.target.value)
                }}
              />
            </Field>
            <Field label={t.queries.to} htmlFor={ids.to}>
              <input
                id={ids.to}
                className={inputClass}
                type="datetime-local"
                value={inputTime(search.to)}
                onChange={(event) => {
                  setTime('to', event.target.value)
                }}
              />
            </Field>
            <span className={styles.filterActions}>
              <Button
                disabled={!hasFilters}
                onClick={() => {
                  void navigate({ search: {}, replace: true })
                }}
              >
                {t.queries.clear}
              </Button>
            </span>
          </fieldset>
        </form>
      </Card>

      <Card flush>
        <div className={styles.liveBar}>
          <Button
            aria-pressed={liveOn}
            aria-describedby={search.to ? `${ids.to}-live` : undefined}
            disabled={Boolean(search.to)}
            onClick={() => {
              if (liveOn) void log.refetch()
              setLiveWanted(!liveOn)
            }}
          >
            {t.queries.live}
          </Button>
          <span
            role="status"
            id={search.to ? `${ids.to}-live` : undefined}
            className={cx(styles.small, styles.muted)}
          >
            {search.to ? t.queries.liveNoEnd : liveStatus}
          </span>
          {live.state === 'closed' ? (
            <Button onClick={live.retry}>{t.queries.liveStart}</Button>
          ) : null}
        </div>
        {log.isError && !log.data ? (
          <ErrorState error={log.error} onRetry={() => void log.refetch()} />
        ) : !log.data ? (
          <Loading />
        ) : (
          <div
            className={cx(log.isPlaceholderData && styles.refetching)}
            aria-busy={log.isFetching}
          >
            <DataTable
              columns={columns}
              rows={rows}
              getRowId={(e) => e.id}
              caption={t.queries.caption}
              empty={t.queries.empty}
            />
            {rows.length > 0 ? (
              <div className={styles.tableFooter}>
                <span className={styles.muted} aria-live={liveOn ? 'off' : 'polite'}>
                  {t.queries.shown(fmt.number(rows.length))}
                </span>
                {log.hasNextPage ? (
                  <Button
                    disabled={log.isFetchingNextPage}
                    onClick={() => void log.fetchNextPage()}
                  >
                    {log.isFetchingNextPage ? t.common.loading : t.common.loadMore}
                  </Button>
                ) : (
                  <span className={styles.muted}>{t.queries.end}</span>
                )}
              </div>
            ) : null}
          </div>
        )}
      </Card>
    </div>
  )
}
