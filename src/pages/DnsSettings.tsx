// SPDX-License-Identifier: AGPL-3.0-or-later
// DNS settings: the upstream servers RuDDI asks, how it answers, its cache, and what
// it keeps of the queries. Each part has its own URL.
import { getRouteApi } from '@tanstack/react-router'
import { useIsAdmin } from '../api/queries.ts'
import { ReadOnlyNote, SectionTabs } from '../components/forms.tsx'
import { PageHeader } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { AnswersSection } from './dns/AnswersSection.tsx'
import { PrivacySection } from './dns/PrivacySection.tsx'
import { ServersSection } from './dns/ServersSection.tsx'
import styles from './pages.module.css'

const route = getRouteApi('/_app/upstreams')

export function DnsSettingsPage() {
  const { t } = useI18n()
  const isAdmin = useIsAdmin()
  const { tab = 'servers' } = route.useSearch()
  const tabs = (['servers', 'answers', 'cache', 'privacy'] as const).map((id) => {
    const search: Record<string, string> = id === 'servers' ? {} : { tab: id }
    return { label: t.dns.tabs[id], to: '/upstreams', search, active: id === tab }
  })

  return (
    <div className={styles.stack}>
      <PageHeader title={t.dns.title} subtitle={t.dns.subtitle} />
      <SectionTabs label={t.dns.sections} items={tabs} />
      {isAdmin ? null : <ReadOnlyNote />}
      {tab === 'servers' ? <ServersSection isAdmin={isAdmin} /> : null}
      {tab === 'answers' ? (
        <AnswersSection isAdmin={isAdmin} parts={['blocked', 'protection', 'who']} />
      ) : null}
      {tab === 'cache' ? <AnswersSection isAdmin={isAdmin} parts={['cache', 'cacheKeep']} /> : null}
      {tab === 'privacy' ? <PrivacySection isAdmin={isAdmin} /> : null}
    </div>
  )
}
