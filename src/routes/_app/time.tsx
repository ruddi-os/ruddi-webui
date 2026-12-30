// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { timeQuery } from '../../api/queries.ts'
import { TimePage } from '../../pages/Time.tsx'

export const Route = createFileRoute('/_app/time')({
  // Start loading on hover or navigation; the page shows its own loading state.
  loader: ({ context }) => {
    context.queryClient.query(timeQuery).catch(() => undefined)
  },
  component: TimePage,
})
