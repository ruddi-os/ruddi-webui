// SPDX-License-Identifier: AGPL-3.0-or-later
// First-boot setup. Only a device without an admin shows it; afterwards the
// address leads to the dashboard (or the sign-in page).
import { createFileRoute, redirect } from '@tanstack/react-router'
import { deviceNeedsSetup } from '../api/queries.ts'
import { SetupPage } from '../pages/Setup.tsx'

export const Route = createFileRoute('/setup')({
  beforeLoad: async ({ context }) => {
    if (!(await deviceNeedsSetup(context.queryClient))) throw redirect({ to: '/' })
  },
  component: SetupPage,
})
