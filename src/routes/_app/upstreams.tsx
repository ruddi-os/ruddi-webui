// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { dnsSettingsQuery, privacyQuery, upstreamsQuery } from '../../api/queries.ts'
import { DnsSettingsPage } from '../../pages/DnsSettings.tsx'

export type DnsTab = 'servers' | 'answers' | 'cache' | 'privacy'
const TABS: readonly DnsTab[] = ['servers', 'answers', 'cache', 'privacy']

export const Route = createFileRoute('/_app/upstreams')({
  validateSearch: (search: Record<string, unknown>): { tab?: DnsTab | undefined } => ({
    tab: TABS.find((tab) => tab === search.tab && tab !== 'servers'),
  }),
  loaderDeps: ({ search }) => ({ tab: search.tab ?? 'servers' }),
  // Start loading the open part; the page shows its own loading state.
  loader: ({ context, deps }) => {
    const ignore = () => undefined
    if (deps.tab === 'servers') context.queryClient.query(upstreamsQuery).catch(ignore)
    if (deps.tab === 'answers' || deps.tab === 'cache')
      context.queryClient.query(dnsSettingsQuery).catch(ignore)
    if (deps.tab === 'privacy') context.queryClient.query(privacyQuery).catch(ignore)
  },
  component: DnsSettingsPage,
})
