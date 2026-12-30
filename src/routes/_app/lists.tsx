// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { groupsQuery, listsQuery, rulesQuery } from '../../api/queries.ts'
import { ListsPage } from '../../pages/Lists.tsx'

export type ListsTab = 'lists' | 'rules' | 'groups'
const TABS: readonly ListsTab[] = ['lists', 'rules', 'groups']

export const Route = createFileRoute('/_app/lists')({
  validateSearch: (search: Record<string, unknown>): { tab?: ListsTab | undefined } => ({
    tab: TABS.find((tab) => tab === search.tab && tab !== 'lists'),
  }),
  // Start loading on hover or navigation; the page shows its own loading state.
  loader: ({ context }) => {
    const ignore = () => undefined
    context.queryClient.query(listsQuery).catch(ignore)
    context.queryClient.query(rulesQuery).catch(ignore)
    context.queryClient.query(groupsQuery).catch(ignore)
  },
  component: ListsPage,
})
