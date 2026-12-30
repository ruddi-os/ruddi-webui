// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { AboutPage } from '../../pages/About.tsx'

export const Route = createFileRoute('/_app/about')({
  component: AboutPage,
})
