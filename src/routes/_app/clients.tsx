// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { clientsQuery, groupsQuery } from '../../api/queries.ts'
import { ClientsPage } from '../../pages/Clients.tsx'

export const Route = createFileRoute('/_app/clients')({
  loader: ({ context }) => {
    const ignore = () => undefined
    context.queryClient.query(clientsQuery).catch(ignore)
    context.queryClient.query(groupsQuery).catch(ignore)
  },
  component: ClientsPage,
})
