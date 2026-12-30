// SPDX-License-Identifier: AGPL-3.0-or-later
// Renders the whole app (router, query client, i18n) against the mock API.
import { render } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { setCsrfToken, setTransport } from '../api/client.ts'
import { setLiveSource } from '../api/live.ts'
import { I18nProvider } from '../i18n/I18nProvider.tsx'
import type { Locale } from '../i18n/types.ts'
import { createMockApi, type MockOptions } from '../mock/handler.ts'
import { createAppRouter } from '../router.tsx'

export function renderApp(
  path = '/',
  { locale = 'en', mock = { signedIn: true } }: { locale?: Locale; mock?: MockOptions } = {},
) {
  const api = createMockApi(mock)
  const requests: Request[] = []
  setCsrfToken(null)
  setTransport(async (request) => {
    requests.push(request.clone())
    return (await api.handle(request)) ?? new Response(null, { status: 404 })
  })
  setLiveSource(api.live)
  const { router, queryClient } = createAppRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  const view = render(
    <I18nProvider initial={locale}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nProvider>,
  )
  return { ...view, router, queryClient, requests, api }
}
