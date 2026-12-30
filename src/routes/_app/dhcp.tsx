// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { dhcpHostsQuery, dhcpQuery, networkQuery } from '../../api/queries.ts'
import { DhcpPage } from '../../pages/Dhcp.tsx'

export type DhcpTab = 'server' | 'guide'

export const Route = createFileRoute('/_app/dhcp')({
  validateSearch: (search: Record<string, unknown>): { tab?: 'guide' | undefined } => ({
    tab: search.tab === 'guide' ? 'guide' : undefined,
  }),
  loaderDeps: ({ search }) => ({ tab: search.tab ?? 'server' }),
  loader: ({ context, deps }) => {
    const ignore = () => undefined
    context.queryClient.query(dhcpQuery).catch(ignore)
    if (deps.tab === 'guide') context.queryClient.query(networkQuery).catch(ignore)
    else context.queryClient.query(dhcpHostsQuery).catch(ignore)
  },
  component: DhcpPage,
})
