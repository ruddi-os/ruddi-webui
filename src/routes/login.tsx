// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute, redirect } from '@tanstack/react-router'
import { deviceNeedsSetup, keys } from '../api/queries.ts'
import { safeRedirect } from '../lib/redirect.ts'
import { LoginPage } from '../pages/Login.tsx'

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string | undefined } => ({
    redirect: safeRedirect(search.redirect),
  }),
  beforeLoad: async ({ context, search }) => {
    if (context.queryClient.getQueryData(keys.session)) {
      throw redirect({ href: search.redirect ?? '/' })
    }
    if (await deviceNeedsSetup(context.queryClient)) throw redirect({ to: '/setup' })
  },
  component: LoginPage,
})
