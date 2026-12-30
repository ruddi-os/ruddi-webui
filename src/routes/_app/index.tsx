// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { DashboardPage } from '../../pages/Dashboard.tsx'

export const Route = createFileRoute('/_app/')({
  component: DashboardPage,
})
