// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery } from '@tanstack/react-query'
import { historyQuery, summaryQuery, systemInfoQuery, topQuery } from '../api/queries.ts'
import { QueriesChart } from '../components/QueriesChart.tsx'
import { TopList } from '../components/TopList.tsx'
import { Card, ErrorState, Loading, PageHeader, StatTile } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { cx } from '../lib/cx.ts'
import { DeviceFacts } from './DeviceFacts.tsx'
import styles from './pages.module.css'

export function DashboardPage() {
  const { t, fmt } = useI18n()
  const info = useQuery(systemInfoQuery)
  const profile = info.data?.profile
  const summary = useQuery(summaryQuery(profile))
  const history = useQuery(historyQuery('24h', profile))
  const topBlocked = useQuery(topQuery('blocked_domains', 8, profile))
  const topClients = useQuery(topQuery('clients', 8, profile))
  const s = summary.data

  return (
    <div className={styles.stack}>
      <PageHeader title={t.dashboard.title} subtitle={t.dashboard.subtitle} />

      {summary.isError ? (
        <Card>
          <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
        </Card>
      ) : (
        <section className={styles.kpis} aria-label={t.dashboard.title} aria-busy={!s}>
          <StatTile label={t.dashboard.queries} value={s ? fmt.number(s.queries) : '–'} />
          <StatTile
            label={t.dashboard.blocked}
            value={s ? fmt.number(s.blocked) : '–'}
            note={s ? t.dashboard.blockedShare(fmt.percent(s.blockedPercent)) : undefined}
          />
          <StatTile
            label={t.dashboard.activeClients}
            value={s ? fmt.number(s.activeClients) : '–'}
            note={
              s?.queries
                ? t.dashboard.cachedShare(fmt.percent((s.cached / s.queries) * 100, 0))
                : undefined
            }
          />
          <StatTile
            label={t.dashboard.domainsOnLists}
            value={s ? fmt.compact(s.domainsOnLists) : '–'}
          />
        </section>
      )}

      <div className={styles.dashGrid}>
        <Card title={t.dashboard.chartTitle} className={styles.span2}>
          {history.data ? (
            <div className={cx(history.isFetching && styles.refetching)}>
              <QueriesChart buckets={history.data.buckets} />
            </div>
          ) : history.isError ? (
            <ErrorState error={history.error} onRetry={() => void history.refetch()} />
          ) : (
            <Loading />
          )}
        </Card>

        <Card title={t.dashboard.thisDevice}>
          {info.data ? (
            <DeviceFacts info={info.data} />
          ) : info.isError ? (
            <ErrorState error={info.error} onRetry={() => void info.refetch()} />
          ) : (
            <Loading />
          )}
        </Card>
      </div>

      <div className={styles.twoCol}>
        <Card title={t.dashboard.topBlocked}>
          {topBlocked.data ? (
            <TopList items={topBlocked.data.items} tone="blocked" label={t.dashboard.topBlocked} />
          ) : topBlocked.isError ? (
            <ErrorState error={topBlocked.error} onRetry={() => void topBlocked.refetch()} />
          ) : (
            <Loading />
          )}
        </Card>
        <Card title={t.dashboard.topClients}>
          {topClients.data ? (
            <TopList items={topClients.data.items} tone="neutral" label={t.dashboard.topClients} />
          ) : topClients.isError ? (
            <ErrorState error={topClients.error} onRetry={() => void topClients.refetch()} />
          ) : (
            <Loading />
          )}
        </Card>
      </div>
    </div>
  )
}
