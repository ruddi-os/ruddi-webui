// SPDX-License-Identifier: AGPL-3.0-or-later
// Lists and groups: list subscriptions, your own allow and block rules, and the
// groups that decide which clients use which of them. Each section has its own URL.
import { getRouteApi } from '@tanstack/react-router'
import { SectionTabs } from '../components/forms.tsx'
import { PageHeader } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { GroupsSection } from './lists/GroupsSection.tsx'
import { RulesSection } from './lists/RulesSection.tsx'
import { SubscriptionsSection } from './lists/SubscriptionsSection.tsx'
import styles from './pages.module.css'

const route = getRouteApi('/_app/lists')

export function ListsPage() {
  const { t } = useI18n()
  const { tab = 'lists' } = route.useSearch()
  const tabs = (['lists', 'rules', 'groups'] as const).map((id) => {
    const search: Record<string, string> = id === 'lists' ? {} : { tab: id }
    return { label: t.lists.tabs[id], to: '/lists', search, active: id === tab }
  })

  return (
    <div className={styles.stack}>
      <PageHeader title={t.lists.title} subtitle={t.lists.subtitle} />
      <SectionTabs label={t.lists.sections} items={tabs} />
      {tab === 'lists' ? <SubscriptionsSection /> : null}
      {tab === 'rules' ? <RulesSection /> : null}
      {tab === 'groups' ? <GroupsSection /> : null}
    </div>
  )
}
