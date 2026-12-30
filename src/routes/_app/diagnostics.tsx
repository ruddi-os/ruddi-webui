// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { diagnosticsQuery } from '../../api/queries.ts'
import { DiagnosticsPage } from '../../pages/Diagnostics.tsx'

export const Route = createFileRoute('/_app/diagnostics')({
  // Start loading on hover or navigation; the page shows its own loading state.
  loader: ({ context }) => {
    context.queryClient.query(diagnosticsQuery).catch(() => undefined)
  },
  component: DiagnosticsPage,
})
