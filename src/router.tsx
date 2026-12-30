// SPDX-License-Identifier: AGPL-3.0-or-later
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { createRouter, type RouterHistory } from '@tanstack/react-router'
import { isApiError } from './api/client.ts'
import { keys } from './api/queries.ts'
import { Loading } from './components/ui.tsx'
import { routeTree } from './routeTree.gen.ts'

export interface RouterContext {
  queryClient: QueryClient
}

export function createAppRouter(options: { history?: RouterHistory } = {}) {
  // When a request answers 401 the session has ended: drop it and rerun the route
  // guard in _app, which sends the user to the sign-in page. While the router is
  // loading, the guard itself is fetching the session and handles the 401, so
  // reacting here too would start the guard again and loop.
  const onError = (error: unknown) => {
    if (!isApiError(error, 401) || router.state.isLoading) return
    queryClient.removeQueries({ queryKey: keys.session })
    // The sign-in and setup pages answer their own 401s (wrong password, wrong code).
    if (!['/login', '/setup'].includes(router.state.location.pathname)) void router.invalidate()
  }

  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 5_000,
        retry: (count, error) =>
          !isApiError(error) ||
          (error.status >= 500 && count < 2) ||
          (error.status === 0 && count < 2),
        refetchIntervalInBackground: false,
      },
    },
  })

  const router = createRouter({
    routeTree,
    ...(options.history ? { history: options.history } : {}),
    context: { queryClient },
    // Let TanStack Query decide when data is stale.
    defaultPreloadStaleTime: 0,
    defaultPreload: 'intent',
    defaultPendingComponent: () => <Loading />,
    scrollRestoration: true,
  })

  return { router, queryClient }
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>['router']
  }
}
