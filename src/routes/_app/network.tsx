// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { networkPageQuery } from '../../api/queries.ts'
import { NetworkPage } from '../../pages/Network.tsx'

export const Route = createFileRoute('/_app/network')({
  loader: ({ context }) => {
    context.queryClient.query(networkPageQuery).catch(() => undefined)
  },
  component: NetworkPage,
})
