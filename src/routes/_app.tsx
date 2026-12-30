// SPDX-License-Identifier: AGPL-3.0-or-later
// Layout route for every signed-in page. Its guard loads the session and sends
// visitors without one to the sign-in page.
import { Outlet, createFileRoute, redirect } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { isApiError } from '../api/client.ts'
import { deviceNeedsSetup, sessionQuery } from '../api/queries.ts'
import { AppShell } from '../components/AppShell.tsx'

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    try {
      // Reuse a cached session; the session query itself revalidates in the shell.
      await context.queryClient.query({ ...sessionQuery, staleTime: 'static' })
    } catch (error) {
      if (isApiError(error, 401)) {
        // A new device has no accounts yet: its first-boot setup comes first.
        if (await deviceNeedsSetup(context.queryClient)) throw redirect({ to: '/setup' })
        throw redirect({ to: '/login', search: { redirect: location.href } })
      }
      throw error
    }
  },
  component: AppLayout,
})

function AppLayout() {
  const { data: session } = useQuery(sessionQuery)
  if (!session) return null
  return (
    <AppShell session={session}>
      <Outlet />
    </AppShell>
  )
}
