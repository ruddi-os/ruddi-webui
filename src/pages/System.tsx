// SPDX-License-Identifier: AGPL-3.0-or-later
// System: the device itself. Its name and settings with restart and shut down,
// SSH, backups, and the factory reset. Each part has its own URL.
import { getRouteApi } from '@tanstack/react-router'
import { useIsAdmin } from '../api/queries.ts'
import { ReadOnlyNote, SectionTabs } from '../components/forms.tsx'
import { PageHeader } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { BackupSection } from './system/BackupSection.tsx'
import { DeviceSection } from './system/DeviceSection.tsx'
import { ResetSection } from './system/ResetSection.tsx'
import { SshSection } from './system/SshSection.tsx'
import styles from './pages.module.css'

const route = getRouteApi('/_app/system')

export function SystemPage() {
  const { t } = useI18n()
  const isAdmin = useIsAdmin()
  const { tab = 'device' } = route.useSearch()
  // Backups and the factory reset are for admins only.
  const ids = isAdmin
    ? (['device', 'ssh', 'backup', 'reset'] as const)
    : (['device', 'ssh'] as const)
  const tabs = ids.map((id) => {
    const search: Record<string, string> = id === 'device' ? {} : { tab: id }
    return { label: t.system.tabs[id], to: '/system', search, active: id === tab }
  })

  return (
    <div className={styles.stack}>
      <PageHeader title={t.system.title} subtitle={t.system.subtitle} />
      <SectionTabs label={t.system.sections} items={tabs} />
      {isAdmin ? null : <ReadOnlyNote />}
      {tab === 'device' ? <DeviceSection isAdmin={isAdmin} /> : null}
      {tab === 'ssh' ? <SshSection isAdmin={isAdmin} /> : null}
      {tab === 'backup' && isAdmin ? <BackupSection /> : null}
      {tab === 'reset' && isAdmin ? <ResetSection /> : null}
    </div>
  )
}
