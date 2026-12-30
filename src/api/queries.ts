// SPDX-License-Identifier: AGPL-3.0-or-later
// TanStack Query options and mutations for every API call the UI makes.
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query'
import { api, setCsrfToken, unwrap, unwrapFile, within } from './client.ts'
import type {
  BlockingChange,
  ClientUpdate,
  Dhcp,
  DhcpHostInput,
  DhcpScopeInput,
  DhcpUpdate,
  DnsSettingsChange,
  PrivacyChange,
  UpstreamsChange,
  TimeChange,
  SystemSettingsChange,
  FactoryReset,
  Restore,
  EthernetInput,
  ForwarderInput,
  GroupInput,
  GroupUpdate,
  HistoryRange,
  ListCreate,
  ListUpdate,
  LocalRecordInput,
  LoginRequest,
  LookupRequest,
  Network,
  PasswordChange,
  PasswordCheck,
  Profile,
  RuleInput,
  RuleUpdate,
  Session,
  SetupClaim,
  StatusFilter,
  TokenCreate,
  TopKind,
  TotpChallenge,
  TotpRequest,
  UpdateSettings,
  UpdateStatus,
  UserCreate,
  UserUpdate,
  WifiInput,
} from './types.ts'

/** Polling is three times slower on the `lite` profile (Pi 1 and Zero). */
export function pollInterval(profile: Profile | undefined, baseMs: number): number {
  return profile === 'lite' ? baseMs * 3 : baseMs
}

export const keys = {
  session: ['session'] as const,
  systemInfo: ['system', 'info'] as const,
  summary: ['stats', 'summary'] as const,
  history: (range: HistoryRange) => ['stats', 'history', range] as const,
  top: (kind: TopKind, limit: number) => ['stats', 'top', kind, limit] as const,
  blocking: ['blocking'] as const,
  queries: (filters: QueryLogFilters) => ['queries', filters] as const,
  lists: ['lists'] as const,
  diagnostics: ['diagnostics'] as const,
  updates: ['updates'] as const,
  network: ['network'] as const,
  networkChange: ['network', 'change'] as const,
  dhcp: ['dhcp'] as const,
  dhcpHosts: ['dhcp', 'hosts'] as const,
  dhcpLeases: ['dhcp', 'leases'] as const,
  upstreams: ['upstreams'] as const,
  dnsSettings: ['dns', 'settings'] as const,
  privacy: ['privacy'] as const,
  time: ['time'] as const,
  timeZones: ['time', 'zones'] as const,
  systemSettings: ['system', 'settings'] as const,
  ssh: ['ssh'] as const,
  setup: ['setup'] as const,
  account: ['account'] as const,
  users: ['users'] as const,
  tokens: ['tokens'] as const,
  groups: ['groups'] as const,
  rules: ['rules'] as const,
  clients: ['clients'] as const,
  localRecords: ['local-dns', 'records'] as const,
  forwarders: ['local-dns', 'forwarders'] as const,
  explain: (domain: string, group: string) => ['tools', 'explain', domain, group] as const,
}

export const sessionQuery = queryOptions({
  queryKey: keys.session,
  queryFn: async () => {
    const session = await unwrap(api.GET('/api/v1/auth/session'))
    setCsrfToken(session.csrfToken)
    return session
  },
  staleTime: 60_000,
  retry: false,
})

export const systemInfoQuery = queryOptions({
  queryKey: keys.systemInfo,
  queryFn: () => unwrap(api.GET('/api/v1/system/info')),
  staleTime: 60_000,
})

export const summaryQuery = (profile?: Profile) =>
  queryOptions({
    queryKey: keys.summary,
    queryFn: () => unwrap(api.GET('/api/v1/stats/summary')),
    refetchInterval: pollInterval(profile, 10_000),
  })

export const historyQuery = (range: HistoryRange, profile?: Profile) =>
  queryOptions({
    queryKey: keys.history(range),
    queryFn: () => unwrap(api.GET('/api/v1/stats/history', { params: { query: { range } } })),
    refetchInterval: pollInterval(profile, 60_000),
  })

export const topQuery = (kind: TopKind, limit: number, profile?: Profile) =>
  queryOptions({
    queryKey: keys.top(kind, limit),
    queryFn: () => unwrap(api.GET('/api/v1/stats/top', { params: { query: { kind, limit } } })),
    refetchInterval: pollInterval(profile, 30_000),
  })

export const blockingQuery = queryOptions({
  queryKey: keys.blocking,
  queryFn: () => unwrap(api.GET('/api/v1/blocking')),
  refetchInterval: 15_000,
})

export interface QueryLogFilters {
  client?: string | undefined
  domain?: string | undefined
  status?: StatusFilter | undefined
  qtype?: string | undefined
  /** Id of a list that blocked the query or let it through. */
  list?: string | undefined
  /** Not older than this (RFC 3339). */
  from?: string | undefined
  /** Older than this (RFC 3339). */
  to?: string | undefined
}

export const QUERY_LOG_PAGE_SIZE = 100

export const queryLogQuery = (filters: QueryLogFilters) =>
  infiniteQueryOptions({
    queryKey: keys.queries(filters),
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/queries', {
          params: {
            query: {
              ...filters,
              limit: QUERY_LOG_PAGE_SIZE,
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  })

/** Well-known lists; under the lists' key, so adding one marks it as added. */
export const listCatalogQuery = queryOptions({
  queryKey: [...keys.lists, 'catalog'] as const,
  queryFn: () => unwrap(api.GET('/api/v1/lists/catalog')),
  staleTime: 5 * 60_000,
})

export const listsQuery = queryOptions({
  queryKey: keys.lists,
  queryFn: () => unwrap(api.GET('/api/v1/lists')),
  // Poll while a new list is still on its first download.
  refetchInterval: (query) =>
    query.state.data?.items.some((l) => l.health.state === 'pending') ? 2000 : false,
})

export const diagnosticsQuery = queryOptions({
  queryKey: keys.diagnostics,
  queryFn: () => unwrap(api.GET('/api/v1/diagnostics')),
  refetchInterval: 60_000,
})

/** Phases in which the device works on an update. */
export const isUpdating = (status: UpdateStatus) =>
  status.phase !== 'idle' && status.phase !== 'ready'

export const updatesQuery = queryOptions({
  queryKey: keys.updates,
  queryFn: () => unwrap(api.GET('/api/v1/updates')),
  // Follow a running update closely, also through the restart.
  refetchInterval: (query) => (query.state.data && isUpdating(query.state.data) ? 2000 : 60_000),
})

export function useSetBlocking() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (change: BlockingChange) => unwrap(api.PUT('/api/v1/blocking', { body: change })),
    onSuccess: (status) => {
      queryClient.setQueryData(keys.blocking, status)
      void queryClient.invalidateQueries({ queryKey: keys.summary })
    },
  })
}

/** Step 1 answered with a two-factor challenge instead of a session. */
export function isTotpChallenge(result: Session | TotpChallenge): result is TotpChallenge {
  return 'challenge' in result
}

function useStartSession() {
  const queryClient = useQueryClient()
  return (session: Session) => {
    setCsrfToken(session.csrfToken)
    queryClient.setQueryData(keys.session, session)
  }
}

/** Sign-in step 1: username and password. Resolves to a session, or to a challenge. */
export function useLogin() {
  const startSession = useStartSession()
  return useMutation({
    mutationFn: (body: LoginRequest) => unwrap(api.POST('/api/v1/auth/login', { body })),
    onSuccess: (result) => {
      if (!isTotpChallenge(result)) startSession(result)
    },
  })
}

/** Sign-in step 2: the two-factor code. */
export function useLoginTotp() {
  const startSession = useStartSession()
  return useMutation({
    mutationFn: (body: TotpRequest) => unwrap(api.POST('/api/v1/auth/login/totp', { body })),
    onSuccess: startSession,
  })
}

export function useLogout() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { response } = await api.POST('/api/v1/auth/logout')
      // A 401 means the session had already ended: the user is signed out either way.
      if (!response.ok && response.status !== 401) throw new Error(`HTTP ${response.status}`)
    },
    onSettled: () => {
      setCsrfToken(null)
      queryClient.clear()
    },
  })
}

// --- M5 resources -----------------------------------------------------------------------

export const setupQuery = queryOptions({
  queryKey: keys.setup,
  queryFn: () => unwrap(api.GET('/api/v1/setup')),
  staleTime: 0,
  retry: false,
})

/** True when the signed-in user may change settings. */
export function useIsAdmin(): boolean {
  const { data } = useQuery(sessionQuery)
  return data?.user.role === 'admin'
}

/** True when the device has no admin yet and shows its first-boot setup. */
export async function deviceNeedsSetup(queryClient: QueryClient): Promise<boolean> {
  try {
    return (await queryClient.query(setupQuery)).state === 'unclaimed'
  } catch {
    return false
  }
}

export const accountQuery = queryOptions({
  queryKey: keys.account,
  queryFn: () => unwrap(api.GET('/api/v1/account')),
})

export const usersQuery = queryOptions({
  queryKey: keys.users,
  queryFn: () => unwrap(api.GET('/api/v1/users')),
})

export const tokensQuery = queryOptions({
  queryKey: keys.tokens,
  queryFn: () => unwrap(api.GET('/api/v1/tokens')),
})

export const groupsQuery = queryOptions({
  queryKey: keys.groups,
  queryFn: () => unwrap(api.GET('/api/v1/groups')),
  staleTime: 30_000,
})

export const rulesQuery = queryOptions({
  queryKey: keys.rules,
  queryFn: () => unwrap(api.GET('/api/v1/rules')),
})

export const clientsQuery = queryOptions({
  queryKey: keys.clients,
  queryFn: () => unwrap(api.GET('/api/v1/clients')),
})

export const localRecordsQuery = queryOptions({
  queryKey: keys.localRecords,
  queryFn: () => unwrap(api.GET('/api/v1/local-dns/records')),
})

export const forwardersQuery = queryOptions({
  queryKey: keys.forwarders,
  queryFn: () => unwrap(api.GET('/api/v1/local-dns/forwarders')),
})

export const explainQuery = (domain: string, group: string) =>
  queryOptions({
    queryKey: keys.explain(domain, group),
    queryFn: () =>
      unwrap(api.GET('/api/v1/tools/explain', { params: { query: { domain, group } } })),
    enabled: domain.length > 0,
    staleTime: 0,
  })

/** A mutation that refetches the given queries before it counts as done. */
function useApiMutation<Vars, Data>(
  mutationFn: (vars: Vars) => Promise<Data>,
  invalidate: readonly QueryKey[],
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all(invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  })
}

export function useChangeUpdateSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateSettings) => unwrap(api.PATCH('/api/v1/updates', { body })),
    // A status that was asked for before the change must not win.
    onMutate: () => queryClient.cancelQueries({ queryKey: keys.updates }),
    onSuccess: (status) => {
      queryClient.setQueryData(keys.updates, status)
      void queryClient.invalidateQueries({ queryKey: keys.diagnostics })
    },
  })
}
export const useCheckForUpdates = () =>
  useApiMutation(() => unwrap(api.POST('/api/v1/updates/check')), [keys.updates, keys.diagnostics])
export const useInstallUpdate = () =>
  useApiMutation(() => unwrap(api.POST('/api/v1/updates/install')), [keys.updates])

/** GET /network gives up early: while a change is tried, the old address may be gone. */
const NETWORK_LIMIT_MS = 5000

export const networkQuery = queryOptions({
  queryKey: keys.network,
  queryFn: ({ signal }) =>
    unwrap(api.GET('/api/v1/network', { signal: within(NETWORK_LIMIT_MS, signal) })),
  // A change waits for its confirmation: follow its countdown.
  refetchInterval: (query) => (query.state.data?.pending ? 3000 : false),
})

/**
 * How often the Connection page asks again: while a change is tried, for a minute
 * after it (an address from the router comes later), and while Wi-Fi is joining.
 */
export function networkPollMs(n: Network, msSinceTrial: number): number | false {
  if (n.pending || msSinceTrial < 60_000) return 3000
  const wifi = n.wifi.status
  return n.wifi.enabled && wifi && !wifi.connected ? 5000 : false
}

const lastTrial = new WeakMap<object, number>()
export const networkPageQuery = queryOptions({
  ...networkQuery,
  refetchInterval: (query) => {
    const n = query.state.data
    if (!n) return false
    if (n.pending) lastTrial.set(query, Date.now())
    return networkPollMs(n, Date.now() - (lastTrial.get(query) ?? 0))
  },
})

function useChangeNetwork<Body>(send: (body: Body) => Promise<Network>) {
  const queryClient = useQueryClient()
  return useMutation({
    // NetworkTrial keeps a change by itself when it was made in this tab.
    mutationKey: keys.networkChange,
    mutationFn: send,
    onMutate: () => queryClient.cancelQueries({ queryKey: keys.network }),
    onSuccess: (network) => {
      queryClient.setQueryData(keys.network, network)
      // Whether DHCP can be turned on depends on a fixed address.
      void queryClient.invalidateQueries({ queryKey: keys.dhcp })
    },
  })
}
export const useUpdateEthernet = () =>
  useChangeNetwork((body: EthernetInput) => unwrap(api.PATCH('/api/v1/network/ethernet', { body })))
export const useUpdateWifi = () =>
  useChangeNetwork((body: WifiInput) => unwrap(api.PATCH('/api/v1/network/wifi', { body })))
/** Keeps network settings on trial. Only a request over the new settings counts. */
export const confirmNetwork = () =>
  unwrap(api.POST('/api/v1/network/confirm', { signal: within(3000) }))

export function useClaimDevice() {
  const startSession = useStartSession()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: SetupClaim) => unwrap(api.POST('/api/v1/setup/claim', { body })),
    onSuccess: (session) => {
      startSession(session)
      queryClient.setQueryData(keys.setup, (old) => old && { ...old, state: 'claimed' as const })
    },
  })
}

export const useChangePassword = () =>
  useApiMutation(
    (body: PasswordChange) => unwrap(api.POST('/api/v1/account/password', { body })),
    [keys.account],
  )
export const useStartTotp = () =>
  useApiMutation((body: PasswordCheck) => unwrap(api.POST('/api/v1/account/totp', { body })), [])
export const useConfirmTotp = () =>
  useApiMutation(
    (code: string) => unwrap(api.POST('/api/v1/account/totp/confirm', { body: { code } })),
    [keys.account, keys.users],
  )
export const useDisableTotp = () =>
  useApiMutation(
    (body: PasswordCheck) => unwrap(api.POST('/api/v1/account/totp/disable', { body })),
    [keys.account, keys.users],
  )
export const useNewRecoveryCodes = () =>
  useApiMutation(
    (body: PasswordCheck) => unwrap(api.POST('/api/v1/account/recovery-codes', { body })),
    [keys.account],
  )

export const useCreateUser = () =>
  useApiMutation((body: UserCreate) => unwrap(api.POST('/api/v1/users', { body })), [keys.users])
export const useUpdateUser = () =>
  useApiMutation(
    ({ name, ...body }: UserUpdate & { name: string }) =>
      unwrap(api.PATCH('/api/v1/users/{name}', { params: { path: { name } }, body })),
    [keys.users],
  )
export const useDeleteUser = () =>
  useApiMutation(
    (name: string) => unwrap(api.DELETE('/api/v1/users/{name}', { params: { path: { name } } })),
    [keys.users],
  )

export const useCreateToken = () =>
  useApiMutation((body: TokenCreate) => unwrap(api.POST('/api/v1/tokens', { body })), [keys.tokens])
export const useDeleteToken = () =>
  useApiMutation(
    (id: string) => unwrap(api.DELETE('/api/v1/tokens/{id}', { params: { path: { id } } })),
    [keys.tokens],
  )

export const useCreateGroup = () =>
  useApiMutation((body: GroupInput) => unwrap(api.POST('/api/v1/groups', { body })), [keys.groups])
export const useUpdateGroup = () =>
  useApiMutation(
    ({ id, ...body }: GroupUpdate & { id: string }) =>
      unwrap(api.PATCH('/api/v1/groups/{id}', { params: { path: { id } }, body })),
    [keys.groups],
  )
export const useDeleteGroup = () =>
  useApiMutation(
    (id: string) => unwrap(api.DELETE('/api/v1/groups/{id}', { params: { path: { id } } })),
    [keys.groups, keys.clients, keys.lists, keys.rules],
  )

export const useCreateList = () =>
  useApiMutation(
    (body: ListCreate) => unwrap(api.POST('/api/v1/lists', { body })),
    [keys.lists, keys.summary],
  )
export const useUpdateList = () =>
  useApiMutation(
    ({ id, ...body }: ListUpdate & { id: string }) =>
      unwrap(api.PATCH('/api/v1/lists/{id}', { params: { path: { id } }, body })),
    [keys.lists, keys.summary],
  )
export const useDeleteList = () =>
  useApiMutation(
    (id: string) => unwrap(api.DELETE('/api/v1/lists/{id}', { params: { path: { id } } })),
    [keys.lists, keys.summary],
  )
export const useRefreshLists = () =>
  useApiMutation(() => unwrap(api.POST('/api/v1/lists/refresh')), [keys.lists])

export const useCreateRule = () =>
  useApiMutation((body: RuleInput) => unwrap(api.POST('/api/v1/rules', { body })), [keys.rules])
export const useUpdateRule = () =>
  useApiMutation(
    ({ id, ...body }: RuleUpdate & { id: string }) =>
      unwrap(api.PATCH('/api/v1/rules/{id}', { params: { path: { id } }, body })),
    [keys.rules],
  )
export const useDeleteRule = () =>
  useApiMutation(
    (id: string) => unwrap(api.DELETE('/api/v1/rules/{id}', { params: { path: { id } } })),
    [keys.rules],
  )

export const useUpdateClient = () =>
  useApiMutation(
    ({ id, ...body }: ClientUpdate & { id: string }) =>
      unwrap(api.PATCH('/api/v1/clients/{id}', { params: { path: { id } }, body })),
    [keys.clients, keys.groups],
  )

export const useCreateRecord = () =>
  useApiMutation(
    (body: LocalRecordInput) => unwrap(api.POST('/api/v1/local-dns/records', { body })),
    [keys.localRecords],
  )
export const useUpdateRecord = () =>
  useApiMutation(
    ({ id, ...body }: LocalRecordInput & { id: string }) =>
      unwrap(api.PATCH('/api/v1/local-dns/records/{id}', { params: { path: { id } }, body })),
    [keys.localRecords],
  )
export const useDeleteRecord = () =>
  useApiMutation(
    (id: string) =>
      unwrap(api.DELETE('/api/v1/local-dns/records/{id}', { params: { path: { id } } })),
    [keys.localRecords],
  )
export const useCreateForwarder = () =>
  useApiMutation(
    (body: ForwarderInput) => unwrap(api.POST('/api/v1/local-dns/forwarders', { body })),
    [keys.forwarders],
  )
export const useDeleteForwarder = () =>
  useApiMutation(
    (id: string) =>
      unwrap(api.DELETE('/api/v1/local-dns/forwarders/{id}', { params: { path: { id } } })),
    [keys.forwarders],
  )

export const useLookup = () =>
  useApiMutation((body: LookupRequest) => unwrap(api.POST('/api/v1/tools/lookup', { body })), [])

/**
 * How often the DHCP page asks again: often while the server starts or looks for
 * another server, now and then while it serves (leases come and go).
 */
export function dhcpPollMs(d: Dhcp): number | false {
  if (!d.enabled) return false
  const busy = !d.running || d.scopes.some((s) => !s.status || s.status.state === 'checking')
  return busy ? 2000 : 15_000
}

export const dhcpQuery = queryOptions({
  queryKey: keys.dhcp,
  queryFn: () => unwrap(api.GET('/api/v1/dhcp')),
  // What the server does now, and whether the network settings allow it.
  staleTime: 0,
  refetchInterval: (query) => (query.state.data ? dhcpPollMs(query.state.data) : false),
})

export const dhcpHostsQuery = queryOptions({
  queryKey: keys.dhcpHosts,
  queryFn: () => unwrap(api.GET('/api/v1/dhcp/hosts')),
})

/** Leases; `serving` (networks being served) in the key fetches anew when one starts. */
export const dhcpLeasesQuery = (serving: number) =>
  queryOptions({
    queryKey: [...keys.dhcpLeases, serving],
    queryFn: () => unwrap(api.GET('/api/v1/dhcp/leases')),
    refetchInterval: 15_000,
  })

export function useChangeDhcp() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: DhcpUpdate) => unwrap(api.PATCH('/api/v1/dhcp', { body })),
    onMutate: () => queryClient.cancelQueries({ queryKey: keys.dhcp, exact: true }),
    onSuccess: (dhcp) => {
      queryClient.setQueryData(keys.dhcp, dhcp)
      void queryClient.invalidateQueries({ queryKey: keys.dhcpLeases })
      void queryClient.invalidateQueries({ queryKey: keys.diagnostics })
    },
  })
}
export const useCheckDhcpServers = () =>
  useApiMutation(() => unwrap(api.POST('/api/v1/dhcp/check')), [keys.dhcp])
/** Adds a network, or changes the one called `name`. */
export const useSaveDhcpScope = () =>
  useApiMutation(
    ({ name, body }: { name: string | null; body: DhcpScopeInput }) =>
      name === null
        ? unwrap(api.POST('/api/v1/dhcp/scopes', { body }))
        : unwrap(api.PATCH('/api/v1/dhcp/scopes/{name}', { params: { path: { name } }, body })),
    [keys.dhcp],
  )
export const useDeleteDhcpScope = () =>
  useApiMutation(
    (name: string) =>
      unwrap(api.DELETE('/api/v1/dhcp/scopes/{name}', { params: { path: { name } } })),
    [keys.dhcp],
  )
/** Adds a known device, or changes the one with this id. */
export const useSaveDhcpHost = () =>
  useApiMutation(
    ({ id, body }: { id: string | null; body: DhcpHostInput }) =>
      id === null
        ? unwrap(api.POST('/api/v1/dhcp/hosts', { body }))
        : unwrap(api.PATCH('/api/v1/dhcp/hosts/{id}', { params: { path: { id } }, body })),
    [keys.dhcp],
  )
export const useDeleteDhcpHost = () =>
  useApiMutation(
    (id: string) => unwrap(api.DELETE('/api/v1/dhcp/hosts/{id}', { params: { path: { id } } })),
    [keys.dhcp],
  )
export const useForgetDhcpLease = () =>
  useApiMutation(
    (ip: string) => unwrap(api.DELETE('/api/v1/dhcp/leases/{ip}', { params: { path: { ip } } })),
    [keys.dhcpLeases, keys.dhcp],
  )

export const upstreamsQuery = queryOptions({
  queryKey: keys.upstreams,
  queryFn: () => unwrap(api.GET('/api/v1/upstreams')),
  // Health comes a few seconds after a change, then changes slowly.
  refetchInterval: (query) => (query.state.data?.servers.some((s) => !s.status) ? 3000 : 30_000),
})

export const dnsSettingsQuery = queryOptions({
  queryKey: keys.dnsSettings,
  queryFn: () => unwrap(api.GET('/api/v1/dns/settings')),
})

export const privacyQuery = queryOptions({
  queryKey: keys.privacy,
  queryFn: () => unwrap(api.GET('/api/v1/privacy')),
})

/** A change answers with the whole object, so the cache takes it as it is. */
function useSettingsChange<Body, Data>(key: QueryKey, send: (body: Body) => Promise<Data>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: send,
    onMutate: () => queryClient.cancelQueries({ queryKey: key, exact: true }),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data)
    },
  })
}
export const useChangeUpstreams = () =>
  useSettingsChange(keys.upstreams, (body: UpstreamsChange) =>
    unwrap(api.PATCH('/api/v1/upstreams', { body })),
  )
export const useTestUpstream = () =>
  useMutation({
    mutationFn: (server: string) =>
      unwrap(api.POST('/api/v1/upstreams/test', { body: { server } })),
  })
export const useChangeDnsSettings = () =>
  useSettingsChange(keys.dnsSettings, (body: DnsSettingsChange) =>
    unwrap(api.PATCH('/api/v1/dns/settings', { body })),
  )
export const useFlushCache = () =>
  useMutation({ mutationFn: () => unwrap(api.POST('/api/v1/dns/flush-cache')) })
export const useChangePrivacy = () =>
  useSettingsChange(keys.privacy, (body: PrivacyChange) =>
    unwrap(api.PATCH('/api/v1/privacy', { body })),
  )
/** Deletes every recorded query and the statistics made from them. */
export const useClearQueries = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/queries')),
    onSuccess: () =>
      queryClient.invalidateQueries({
        predicate: (q) => q.queryKey[0] === 'queries' || q.queryKey[0] === 'stats',
      }),
  })
}

export const timeQuery = queryOptions({
  queryKey: keys.time,
  queryFn: () => unwrap(api.GET('/api/v1/time')),
  // The time service answers again a few seconds after new servers.
  refetchInterval: (query) => (query.state.data && !query.state.data.sources ? 2000 : 30_000),
})

export const timeZonesQuery = queryOptions({
  queryKey: keys.timeZones,
  queryFn: () => unwrap(api.GET('/api/v1/time/zones')),
  staleTime: Infinity,
})

export const useChangeTime = () =>
  useSettingsChange(keys.time, (body: TimeChange) => unwrap(api.PATCH('/api/v1/time', { body })))

export const useSetClock = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (time: string) => unwrap(api.POST('/api/v1/time/set', { body: { time } })),
    onSuccess: (data) => {
      queryClient.setQueryData(keys.time, data)
      return queryClient.invalidateQueries({ queryKey: keys.systemInfo })
    },
  })
}

export const systemSettingsQuery = queryOptions({
  queryKey: keys.systemSettings,
  queryFn: () => unwrap(api.GET('/api/v1/system/settings')),
})

export const useChangeSystemSettings = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: SystemSettingsChange) =>
      unwrap(api.PATCH('/api/v1/system/settings', { body })),
    onSuccess: (data) => {
      queryClient.setQueryData(keys.systemSettings, data)
      // The name and the profile show in the device's facts too.
      return queryClient.invalidateQueries({ queryKey: keys.systemInfo })
    },
  })
}

export const useRestart = () =>
  useMutation({ mutationFn: () => unwrap(api.POST('/api/v1/system/restart')) })
export const useShutdown = () =>
  useMutation({ mutationFn: () => unwrap(api.POST('/api/v1/system/shutdown')) })
export const useFactoryReset = () =>
  useMutation({
    mutationFn: (body: FactoryReset) => unwrap(api.POST('/api/v1/system/factory-reset', { body })),
  })

export const sshQuery = queryOptions({
  queryKey: keys.ssh,
  queryFn: () => unwrap(api.GET('/api/v1/ssh')),
})

export const useChangeSsh = () =>
  useSettingsChange(
    keys.ssh,
    (body: { enabled: boolean; passwordLogin?: boolean; password?: string }) =>
      unwrap(api.PATCH('/api/v1/ssh', { body })),
  )

export const useAddSshKey = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { key: string; password: string }) =>
      unwrap(api.POST('/api/v1/ssh/keys', { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.ssh }),
  })
}

export const useDeleteSshKey = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/ssh/keys/{id}', { params: { path: { id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.ssh }),
  })
}

/** The backup file and the name the device gives it. */
export const fetchBackup = () =>
  unwrapFile(api.GET('/api/v1/backup', { parseAs: 'text' }), 'ruddi-settings.toml')

/** The file for support; the device can take two minutes to make it. */
export const fetchSupportFile = () =>
  unwrapFile(api.GET('/api/v1/diagnostics/bundle', { parseAs: 'text' }), 'ruddi-support.txt')

export const useCheckBackup = () =>
  useMutation({
    mutationFn: (file: string) => unwrap(api.POST('/api/v1/backup/check', { body: { file } })),
  })

export const useRestoreBackup = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: Restore) => unwrap(api.POST('/api/v1/backup/restore', { body })),
    // Whole parts change: everything shown may be out of date.
    onSuccess: () => queryClient.invalidateQueries(),
  })
}
