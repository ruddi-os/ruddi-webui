// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { forwardersQuery, localRecordsQuery } from '../../api/queries.ts'
import { LocalDnsPage } from '../../pages/LocalDns.tsx'

export const Route = createFileRoute('/_app/local-dns')({
  loader: ({ context }) => {
    const ignore = () => undefined
    context.queryClient.query(localRecordsQuery).catch(ignore)
    context.queryClient.query(forwardersQuery).catch(ignore)
  },
  component: LocalDnsPage,
})
