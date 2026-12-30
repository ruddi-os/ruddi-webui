// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { sshQuery, systemInfoQuery, systemSettingsQuery } from '../../api/queries.ts'
import { SystemPage } from '../../pages/System.tsx'

export type SystemTab = 'device' | 'ssh' | 'backup' | 'reset'
const TABS: readonly SystemTab[] = ['device', 'ssh', 'backup', 'reset']

export const Route = createFileRoute('/_app/system')({
  validateSearch: (search: Record<string, unknown>): { tab?: SystemTab | undefined } => ({
    tab: TABS.find((tab) => tab === search.tab && tab !== 'device'),
  }),
  loaderDeps: ({ search }) => ({ tab: search.tab ?? 'device' }),
  // Start loading the open part; the page shows its own loading state.
  loader: ({ context, deps }) => {
    const ignore = () => undefined
    if (deps.tab === 'device') {
      context.queryClient.query(systemInfoQuery).catch(ignore)
      context.queryClient.query(systemSettingsQuery).catch(ignore)
    }
    if (deps.tab === 'ssh') context.queryClient.query(sshQuery).catch(ignore)
  },
  component: SystemPage,
})
