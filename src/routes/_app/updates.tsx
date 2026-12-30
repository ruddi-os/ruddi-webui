// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { updatesQuery } from '../../api/queries.ts'
import { UpdatesPage } from '../../pages/Updates.tsx'

export const Route = createFileRoute('/_app/updates')({
  // Start loading on hover or navigation; the page shows its own loading state.
  loader: ({ context }) => {
    context.queryClient.query(updatesQuery).catch(() => undefined)
  },
  component: UpdatesPage,
})
