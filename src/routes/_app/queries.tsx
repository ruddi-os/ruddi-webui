// SPDX-License-Identifier: AGPL-3.0-or-later
import { createFileRoute } from '@tanstack/react-router'
import { parseQueryLogSearch } from '../../lib/search.ts'
import { QueryLogPage } from '../../pages/QueryLog.tsx'

export const Route = createFileRoute('/_app/queries')({
  validateSearch: parseQueryLogSearch,
  component: QueryLogPage,
})
