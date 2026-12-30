// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { groupsQuery } from '../../api/queries.ts'
import { ToolsPage } from '../../pages/Tools.tsx'

const text = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined

export const Route = createFileRoute('/_app/tools')({
  // The domain being explained is in the URL, so the query log can link here.
  validateSearch: (
    search: Record<string, unknown>,
  ): { explain?: string | undefined; group?: string | undefined } => ({
    explain: text(search.explain, 253)?.toLowerCase(),
    group: text(search.group, 64),
  }),
  loader: ({ context }) => {
    context.queryClient.query(groupsQuery).catch(() => undefined)
  },
  component: ToolsPage,
})
