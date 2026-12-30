// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { accountQuery } from '../../api/queries.ts'
import { UsersPage } from '../../pages/Users.tsx'

export type UsersTab = 'account' | 'users' | 'tokens'
const TABS: readonly UsersTab[] = ['account', 'users', 'tokens']

export const Route = createFileRoute('/_app/users')({
  validateSearch: (search: Record<string, unknown>): { tab?: UsersTab | undefined } => ({
    tab: TABS.find((tab) => tab === search.tab && tab !== 'account'),
  }),
  loader: ({ context }) => {
    context.queryClient.query(accountQuery).catch(() => undefined)
  },
  component: UsersPage,
})
