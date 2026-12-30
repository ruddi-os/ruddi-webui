// SPDX-License-Identifier: AGPL-3.0-or-later
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createHashHistory } from '@tanstack/react-router'
import { setTransport } from './api/client.ts'
import { I18nProvider } from './i18n/I18nProvider.tsx'
import { isDemo } from './lib/env.ts'
import { applyTheme, readTheme } from './lib/theme.ts'
import { createAppRouter } from './router.tsx'
import './styles/base.css'

applyTheme(readTheme())

async function start() {
  // Written out (not via isDemo) so the bundler sees a constant and drops this branch,
  // and the mock with it, from production builds.
  if (import.meta.env.MODE === 'demo') {
    // The demo answers the API in the browser.
    const { createMockApi } = await import('./mock/handler.ts')
    const { registerDemo } = await import('./lib/demo.ts')
    const mock = createMockApi({ latencyMs: 120, bundleMs: 6000 })
    registerDemo({ resetSetup: mock.resetSetup })
    setTransport(async (request) => (await mock.handle(request)) ?? fetch(request))
    const { setLiveSource } = await import('./api/live.ts')
    setLiveSource(mock.live)
  }

  // The demo runs from any static folder, so it keeps the route in the URL hash.
  const { router, queryClient } = createAppRouter(isDemo ? { history: createHashHistory() } : {})

  const root = document.getElementById('root')
  if (!root) throw new Error('#root is missing from index.html')
  createRoot(root).render(
    <StrictMode>
      <I18nProvider>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </I18nProvider>
    </StrictMode>,
  )
}

void start()
