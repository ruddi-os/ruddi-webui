// SPDX-License-Identifier: AGPL-3.0-or-later
// Users and access: your own account (password, two-factor sign-in), and for
// admins the other users and API tokens. Each section has its own URL.
import { getRouteApi } from '@tanstack/react-router'
import { useIsAdmin } from '../api/queries.ts'
import { SectionTabs } from '../components/forms.tsx'
import { PageHeader } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { AccountSection } from './users/AccountSection.tsx'
import { TokensSection } from './users/TokensSection.tsx'
import { UsersSection } from './users/UsersSection.tsx'
import styles from './pages.module.css'

const route = getRouteApi('/_app/users')

export function UsersPage() {
  const { t } = useI18n()
  const isAdmin = useIsAdmin()
  const { tab: asked = 'account' } = route.useSearch()
  // Other users and tokens are for admins only.
  const tab = isAdmin ? asked : 'account'
  const tabs = (['account', 'users', 'tokens'] as const).map((id) => {
    const search: Record<string, string> = id === 'account' ? {} : { tab: id }
    return { label: t.users.tabs[id], to: '/users', search, active: id === tab }
  })

  return (
    <div className={styles.stack}>
      <PageHeader title={t.users.title} subtitle={t.users.subtitle} />
      {isAdmin ? <SectionTabs label={t.users.sections} items={tabs} /> : null}
      {tab === 'account' ? <AccountSection /> : null}
      {tab === 'users' ? <UsersSection /> : null}
      {tab === 'tokens' ? <TokensSection /> : null}
    </div>
  )
}
