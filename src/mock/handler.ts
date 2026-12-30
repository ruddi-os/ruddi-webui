// SPDX-License-Identifier: AGPL-3.0-or-later
// Mock of the RuDDI API (apid), typed against the generated OpenAPI types. Used by
// `pnpm dev` (as Vite middleware), by the demo build (in the browser) and by tests.
// It mimics the real server's rules that the UI depends on: session required, CSRF
// header on state-changing requests, read-only role, two-step sign-in with a
// two-factor code, login rate limiting, and RFC 9457 problem responses. It is never
// part of the production bundle.
import type {
  BlockingChange,
  BlockingStatus,
  LiveSource,
  LoginRequest,
  QueryLogEntry,
  QueryLogPage,
  Session,
  StatsSummary,
  SystemInfo,
  TopItem,
  TopKind,
  TotpChallenge,
  TotpRequest,
  UpdateMode,
  UpdateSettings,
} from '../api/types.ts'
import { CLOCK_UNSYNCED, LOGIN_CHALLENGE_EXPIRED } from '../api/problems.ts'
import { makeDiagnostics, makeHistory, makeLists, makeQuery, makeQueryLog, rng } from './data.ts'
import { invalid, json, noContent, problem, randomToken } from './http.ts'
import { createResources } from './resources.ts'
import { createDhcp } from './dhcp.ts'
import { createDns } from './dns.ts'
import { createTime } from './time.ts'
import { createSystem, type PowerEvent } from './system.ts'
import { createBackup } from './backup.ts'
import { createNetwork } from './network.ts'
import { createUpdates } from './updates.ts'

export interface MockOptions {
  /** Start with a signed-in admin session (tests). */
  signedIn?: boolean
  /** Start signed in as this user instead; "viewer" has the read-only role (tests). */
  signedInAs?: string
  /** Simulated network delay in ms. */
  latencyMs?: number
  /** Fixed clock for deterministic tests. */
  now?: () => number
  /** Image build to report (changes the resource profile). */
  build?: SystemInfo['build']
  /** Which accounts have two-factor sign-in on. Default: all but "viewer". */
  twoFactor?: (username: string) => boolean
  /** The device clock is not set, so app codes can't be checked (tests). */
  clockUnsynced?: boolean
  /** Start as a new device that still needs its first admin. */
  unclaimed?: boolean
  /** How updates are installed. Default: automatically. */
  updateMode?: UpdateMode
  /** Start with a fixed address instead of one from the router (tests). */
  fixedAddress?: boolean
  /** Start with a fixed address and the DHCP server on and serving (tests). */
  dhcpServing?: boolean
  /** How long the file for support takes to make, in ms. Default: at once. */
  bundleMs?: number
  /** How often the live query log gets new queries, in ms. Default: every second. */
  liveMs?: number
}

export interface MockApi {
  handle: (request: Request) => Promise<Response | null>
  /** The live query log, in place of server-sent events. */
  live: LiveSource
  /** How many live query logs are open (tests). */
  liveStreams: () => number
  /** Ends the current session, as a server restart or timeout would (tests). */
  expireSession: () => void
  /** Makes the device new again, for the demo's first-boot setup. */
  resetSetup: () => void
}

const PREFIX = '/api/v1'
/** Live query logs at a time, for everybody together, as on the device. */
const MAX_WATCHERS = 8
const MAX_LOGIN_FAILURES = 5
const MAX_WRONG_CODES = 5
const CHALLENGE_TTL_MS = 5 * 60_000
/** The demo's stand-in for a wrong two-factor code. */
const WRONG_CODE = '000000'
/** Recovery codes look like ABCD-2345; the mock accepts any of that shape, once each. */
const RECOVERY_CODE = /^[A-Z0-9]{4}[A-Z0-9]{4}$/

interface PendingLogin {
  username: string
  expiresAt: number
  wrongCodes: number
}

export function createMockApi(options: MockOptions = {}): MockApi {
  const now = options.now ?? (() => Date.now())
  const bootedAt = now()
  const log = makeQueryLog(bootedAt, 1500)
  const history = makeHistory(bootedAt)
  const lists = makeLists(bootedAt)
  const diagnostics = makeDiagnostics(bootedAt)
  const updates = createUpdates(now, options.updateMode ?? 'install')
  const build = options.build ?? 'rpi3-5'
  // The rpi1 mock is a Pi Zero W, which has no wired port.
  const network = createNetwork(
    now,
    build !== 'rpi1',
    (options.fixedAddress ?? false) || (options.dhcpServing ?? false),
  )
  const dhcp = createDhcp(now, network, options.dhcpServing ?? false)
  const dns = createDns(now)
  const time = createTime(now, options.clockUnsynced ?? false)
  // A restart or a factory reset makes the device unreachable for a while, and
  // signs everybody out: sessions live in its memory. A shutdown is for good.
  const AWAY_MS = 20_000
  let awayUntil = -Infinity
  let off = false
  // The request that asks for it still gets its answer.
  const system = createSystem(now, (event: PowerEvent) => {
    session = null
    if (event === 'shutdown') off = true
    else awayUntil = now() + AWAY_MS
    if (event === 'reset') resources.resetSetup()
  })
  const q = (text: string | null) => JSON.stringify(text ?? '')
  const backup = createBackup({
    now,
    version: () => updates.current().current.version,
    password: system.password,
    snapshot: () => {
      const sys = system.settings()
      const clock = time.settings()
      return {
        values: {
          'system.hostname': q(sys.hostname),
          'system.status_led': String(sys.statusLed),
          ...(sys.resetButtonGpio === null
            ? {}
            : { 'system.reset_button_gpio': String(sys.resetButtonGpio) }),
          'time.time_zone': q(clock.timeZone),
          'dns.block_ttl': String(dns.blockTtl()),
          'dhcp.enabled': String(dhcp.isEnabled()),
          'network.wifi_ssid': q(network.stored().wifi.ssid),
          'updates.mode': q(updates.current().mode),
          'ssh.enabled': String(system.ssh().enabled && system.ssh().keys.length > 0),
          'ssh.password_login': String(system.ssh().passwordLogin),
        },
        lists: {
          'time.servers': clock.servers.map(q),
          'dns.upstreams': dns.servers().map(q),
          'ssh.keys': system.ssh().keys.map((k) => q(`${k.type} ${k.fingerprint} ${k.comment}`)),
        },
      }
    },
    restore: (parts, values, lists) => {
      const text = (key: string) => {
        const v = values[key]
        return v === undefined ? undefined : (JSON.parse(v) as unknown)
      }
      const texts = (key: string) => lists[key]?.map((v) => JSON.parse(v) as string)
      if (parts.includes('system')) {
        const name = text('system.hostname')
        const led = text('system.status_led')
        const pin = text('system.reset_button_gpio')
        system.restore({
          ...(typeof name === 'string' ? { hostname: name } : {}),
          ...(typeof led === 'boolean' ? { statusLed: led } : {}),
          resetButtonGpio: typeof pin === 'number' ? pin : null,
        })
        const zone = text('time.time_zone')
        const servers = texts('time.servers')
        time.restore({
          ...(typeof zone === 'string' ? { timeZone: zone } : {}),
          ...(servers?.length ? { servers } : {}),
        })
      }
      if (parts.includes('dns')) {
        const ttl = text('dns.block_ttl')
        dns.restore({
          ...(typeof ttl === 'number' ? { blockTtlSeconds: ttl } : {}),
          ...(texts('dns.upstreams') ? { servers: texts('dns.upstreams') } : {}),
        })
      }
      if (parts.includes('updates')) {
        const mode = text('updates.mode')
        if (mode === 'install' || mode === 'check' || mode === 'off') updates.setMode(mode)
      }
      if (parts.includes('ssh')) {
        system.restore(
          {},
          {
            enabled: text('ssh.enabled') === true,
            passwordLogin: text('ssh.password_login') === true,
            lines: texts('ssh.keys') ?? [],
          },
        )
      }
      // The DHCP server stays off until the owner turns it on on its page.
      return parts.includes('dhcp') && text('dhcp.enabled') === true && !dhcp.isEnabled()
    },
  })

  let session: Session | null = options.signedInAs
    ? newSession(options.signedInAs, options.signedInAs === 'viewer' ? 'read_only' : 'admin')
    : options.signedIn
      ? newSession('admin', 'admin')
      : null
  let blocking: BlockingStatus = { state: 'enabled', pausedUntil: null, pausedGroups: [] }
  let loginFailures = 0
  const twoFactor = options.twoFactor ?? ((name: string) => name !== 'viewer')
  const pending = new Map<string, PendingLogin>()
  const usedRecoveryCodes = new Set<string>()

  const resources = createResources(
    {
      now,
      lists,
      unclaimed: options.unclaimed ?? false,
      hostname: 'ruddi',
      twoFactor,
      profile: () => systemInfo().profile,
      upstreams: () => dns.servers(),
    },
    {
      current: () => session,
      start: (name, role) => (session = newSession(name, role)),
    },
  )

  function startSession(name: string): Session {
    resources.recordSignIn(name)
    session = newSession(name, resources.roleOf(name))
    return session
  }

  function newSession(name: string, role: Session['user']['role']): Session {
    return {
      user: { name, role },
      csrfToken: `mock-${randomToken()}`,
      expiresAt: new Date(now() + 8 * 3_600_000).toISOString(),
    }
  }

  function currentBlocking(): BlockingStatus {
    if (blocking.pausedUntil && Date.parse(blocking.pausedUntil) <= now()) {
      blocking = { state: 'enabled', pausedUntil: null, pausedGroups: [] }
    }
    return blocking
  }

  async function route(request: Request, url: URL): Promise<Response | null> {
    const path = url.pathname.slice(url.pathname.indexOf(PREFIX))
    const method = request.method.toUpperCase()

    if (path === `${PREFIX}/auth/login` && method === 'POST') {
      if (loginFailures >= MAX_LOGIN_FAILURES) {
        return problem(429, 'Too many sign-in attempts', { 'Retry-After': '60' })
      }
      const body = (await request.json().catch(() => null)) as LoginRequest | null
      if (!body?.username || !body.password || body.password === 'wrong' || !resources.claimed) {
        loginFailures += 1
        return problem(401, 'Wrong username or password')
      }
      if (resources.totpOn(body.username)) {
        const expiresAt = now() + CHALLENGE_TTL_MS
        const challenge = `chal-${randomToken()}${randomToken()}`
        pending.set(challenge, { username: body.username, expiresAt, wrongCodes: 0 })
        const result: TotpChallenge = { challenge, expiresAt: new Date(expiresAt).toISOString() }
        return json(result, 202)
      }
      loginFailures = 0
      return json(startSession(body.username))
    }

    if (path === `${PREFIX}/auth/login/totp` && method === 'POST') {
      if (loginFailures >= MAX_LOGIN_FAILURES) {
        return problem(429, 'Too many sign-in attempts', { 'Retry-After': '60' })
      }
      const body = (await request.json().catch(() => null)) as TotpRequest | null
      const login = body ? pending.get(body.challenge) : undefined
      if (!body || !login || login.expiresAt <= now() || login.wrongCodes >= MAX_WRONG_CODES) {
        if (body) pending.delete(body.challenge)
        return problem(401, 'Sign-in challenge expired', {}, LOGIN_CHALLENGE_EXPIRED)
      }
      if ('recoveryCode' in body) {
        const recovery = body.recoveryCode.replace(/[\s-]/g, '').toUpperCase()
        if (!RECOVERY_CODE.test(recovery) || usedRecoveryCodes.has(recovery)) {
          login.wrongCodes += 1
          loginFailures += 1
          return problem(401, 'Wrong or used recovery code')
        }
        usedRecoveryCodes.add(recovery)
      } else if (
        !/^[0-9]{6}$/.test(body.code) ||
        body.code === WRONG_CODE ||
        options.clockUnsynced
      ) {
        login.wrongCodes += 1
        loginFailures += 1
        return options.clockUnsynced
          ? problem(401, 'Device clock not set', {}, CLOCK_UNSYNCED)
          : problem(401, 'Wrong code')
      }
      pending.delete(body.challenge)
      loginFailures = 0
      return json(startSession(login.username))
    }

    if (path.startsWith(`${PREFIX}/setup`)) {
      if (method === 'POST' && loginFailures >= MAX_LOGIN_FAILURES) {
        return problem(429, 'Too many attempts', { 'Retry-After': '60' })
      }
      const response = await resources.routeOpen(method, path, request, url)
      if (response?.status === 401) loginFailures += 1
      if (response) return response
    }

    // Everything below needs a session.
    if (!session) return problem(401, 'Not signed in')
    if (method !== 'GET' && request.headers.get('X-CSRF-Token') !== session.csrfToken) {
      return problem(403, 'Missing or wrong CSRF token')
    }
    const resource = await resources.route(method, path, request, url, session)
    if (resource) return resource
    for (const area of [network, dhcp, dns, time, system, backup]) {
      const answer = await area.route(
        method,
        path.slice(PREFIX.length),
        request,
        session.user.role === 'admin',
      )
      if (answer) return answer
    }

    switch (`${method} ${path}`) {
      case `GET ${PREFIX}/auth/session`:
        return json(session)
      case `POST ${PREFIX}/auth/logout`:
        session = null
        return new Response(null, { status: 204 })
      case `GET ${PREFIX}/system/info`:
        return json(systemInfo())
      case `GET ${PREFIX}/stats/summary`:
        return json(summary())
      case `GET ${PREFIX}/stats/history`:
        return json({ range: '24h', bucketSeconds: 3600, buckets: history })
      case `GET ${PREFIX}/stats/top`: {
        const kind = url.searchParams.get('kind') as TopKind | null
        if (kind !== 'domains' && kind !== 'blocked_domains' && kind !== 'clients') {
          return problem(400, 'kind must be domains, blocked_domains or clients')
        }
        const limit = clampInt(url.searchParams.get('limit'), 1, 50, 10)
        return json({ kind, items: top(kind, limit) })
      }
      case `GET ${PREFIX}/blocking`:
        return json(currentBlocking())
      case `PUT ${PREFIX}/blocking`: {
        if (session.user.role !== 'admin') return problem(403, 'Read-only role')
        const change = parseBlockingChange(await request.json().catch(() => null))
        if (!change) return problem(400, 'state must be enabled or paused')
        const seconds = change.durationSeconds ?? null
        if (seconds !== null && (!Number.isInteger(seconds) || seconds < 1 || seconds > 86_400)) {
          return problem(400, 'durationSeconds must be 1 to 86400')
        }
        blocking =
          change.state === 'enabled'
            ? { state: 'enabled', pausedUntil: null, pausedGroups: [] }
            : {
                state: 'paused',
                pausedGroups: [],
                pausedUntil:
                  seconds === null ? null : new Date(now() + seconds * 1000).toISOString(),
              }
        return json(blocking)
      }
      case `GET ${PREFIX}/queries`: {
        const wrong = (['from', 'to'] as const).filter((key) => {
          const value = url.searchParams.get(key)
          return value !== null && value !== '' && Number.isNaN(Date.parse(value))
        })
        if (wrong.length) {
          return invalid(
            wrong.map((key) => [`/${key}`, 'Use a time such as 2027-01-31T18:00:00Z.']),
          )
        }
        return json(queryPage(url.searchParams))
      }
      case `DELETE ${PREFIX}/queries`: {
        if (session.user.role !== 'admin') return problem(403, 'Read-only role')
        log.splice(0)
        for (const bucket of history) {
          bucket.allowed = 0
          bucket.blocked = 0
        }
        return noContent()
      }
      case `GET ${PREFIX}/diagnostics`:
        return json({ items: allDiagnostics() })
      case `GET ${PREFIX}/diagnostics/bundle`:
        if (session.user.role !== 'admin') return problem(403, 'Read-only role')
        return supportFile()
      case `GET ${PREFIX}/updates`:
        return json(updates.current())
      case `PATCH ${PREFIX}/updates`: {
        if (session.user.role !== 'admin') return problem(403, 'Read-only role')
        const { mode } = (await request.json().catch(() => ({}))) as UpdateSettings
        if (mode && !['install', 'check', 'off'].includes(mode)) {
          return problem(400, 'mode must be install, check or off')
        }
        if (mode) updates.setMode(mode)
        return json(updates.current())
      }
      case `POST ${PREFIX}/updates/check`:
      case `POST ${PREFIX}/updates/install`:
        if (session.user.role !== 'admin') return problem(403, 'Read-only role')
        return updates.start(path.endsWith('check') ? 'check' : 'install')
          ? new Response(null, { status: 202 })
          : problem(409, 'An update is already running')
      default:
        return path.startsWith(PREFIX) ? problem(404, 'No such endpoint') : null
    }
  }

  function allDiagnostics() {
    return [...network.diagnostics(), ...updates.diagnostics(), ...diagnostics]
  }

  // One file at a time, as on the device.
  let bundling = false
  async function supportFile(): Promise<Response> {
    if (bundling) {
      return problem(
        409,
        'This file is being made already',
        {},
        undefined,
        'Try again in a minute or two.',
      )
    }
    bundling = true
    try {
      if (options.bundleMs) await new Promise((r) => setTimeout(r, options.bundleMs))
      const info = systemInfo()
      const made = new Date(now())
      const stamp = (secondsAgo: number) =>
        new Date(made.getTime() - secondsAgo * 1000).toISOString().slice(0, 19)
      const text = [
        `RuDDI file for support, made ${made.toISOString()}`,
        'Passwords, keys, list addresses and rules are removed.',
        '',
        '== Device ==',
        `${info.hostname}: ${info.model}, RuDDI OS ${info.version} (${info.build}), core ${info.coreVersion}`,
        `Profile ${info.profile}, up ${String(info.uptimeSeconds)} s, ${String(info.temperatureCelsius)} °C`,
        `Clock: ${info.clock}`,
        '',
        '== Diagnostics ==',
        ...allDiagnostics().map((d) => `${d.since} ${d.severity} ${d.code}: ${d.message}`),
        '',
        '== Settings ==',
        backup.file(),
        '== Log ==',
        `${stamp(3600)} ruddi-sysd: started`,
        `${stamp(3590)} ruddi-dnsd: listening on 192.168.1.2:53 and [fd00::53]:53`,
        `${stamp(1200)} ruddi-listc: 3 lists up to date`,
        `${stamp(60)} ruddi-apid: file for support requested`,
        '',
      ].join('\n')
      const day = made.toISOString().slice(0, 10)
      return new Response(text, {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="ruddi-support-${info.hostname}-${day}.txt"`,
        },
      })
    } finally {
      bundling = false
    }
  }

  function systemInfo(): SystemInfo {
    const lite = build === 'rpi1'
    const chosenProfile = system.profile()
    return {
      hostname: system.hostname(),
      version: updates.current().current.version,
      coreVersion: '0.1.0',
      build,
      model: lite ? 'Raspberry Pi Zero W Rev 1.1' : 'Raspberry Pi 4 Model B Rev 1.5',
      profile: chosenProfile === 'auto' ? (lite ? 'lite' : 'standard') : chosenProfile,
      uptimeSeconds: Math.floor((now() - bootedAt) / 1000) + 3 * 86_400 + 4 * 3600 + 17 * 60,
      clock: time.state(),
      memory: lite
        ? { totalBytes: 436_207_616, availableBytes: 301_989_888, zramUsedBytes: 2_097_152 }
        : { totalBytes: 1_979_711_488, availableBytes: 1_652_555_776, zramUsedBytes: 0 },
      dataPartition: { totalBytes: 1_073_741_824, usedBytes: 196_083_712 },
      temperatureCelsius: lite ? 44.5 : 51.1,
      addresses: { ipv4: ['192.168.1.2'], ipv6: ['fd00::53', '2001:db8:1234::53'] },
    }
  }

  function summary(): StatsSummary {
    const allowed = history.reduce((sum, b) => sum + b.allowed, 0)
    const blocked = history.reduce((sum, b) => sum + b.blocked, 0)
    const queries = allowed + blocked
    const cached = Math.round(allowed * 0.41)
    return {
      since: history[0]?.start ?? new Date(now()).toISOString(),
      queries,
      blocked,
      cached,
      forwarded: allowed - cached,
      blockedPercent: queries ? Math.round((blocked / queries) * 1000) / 10 : 0,
      activeClients: 8,
      domainsOnLists: lists
        .filter((l) => l.enabled && l.kind === 'block')
        .reduce((sum, l) => sum + l.health.entries, 0),
    }
  }

  function top(kind: TopKind, limit: number): TopItem[] {
    const counts = new Map<string, number>()
    for (const entry of log) {
      if (kind === 'blocked_domains' && entry.status !== 'blocked') continue
      const key = kind === 'clients' ? (entry.client.name ?? entry.client.ip) : entry.qname
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    // Scale the sampled log up to the 24-hour totals so the numbers look consistent.
    const scale = Math.max(1, Math.round(summary().queries / Math.max(1, log.length)))
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([name, count]) => ({ name, count: count * scale }))
  }

  /** The filters the log and the live log share. */
  function queryMatcher(params: URLSearchParams): (e: QueryLogEntry) => boolean {
    const client = params.get('client')?.trim().toLowerCase()
    const domain = params.get('domain')?.trim().toLowerCase()
    const status = params.get('status') ?? 'all'
    const qtype = params.get('qtype')?.trim().toUpperCase()
    const list = params.get('list')?.trim()
    const time = (key: string) => {
      const value = params.get(key)
      return value ? Date.parse(value) : Number.NaN
    }
    const from = time('from')
    const to = time('to')
    return (e) =>
      (!client || e.client.ip === client || e.client.name?.toLowerCase() === client) &&
      (!domain || e.qname.includes(domain)) &&
      (status === 'all' ||
        (status === 'blocked' && e.status === 'blocked') ||
        (status === 'allowed' && e.status !== 'blocked' && e.status !== 'rate_limited')) &&
      (!qtype || e.qtype === qtype) &&
      (!list || e.reason?.listId === list) &&
      (Number.isNaN(from) || Date.parse(e.time) >= from) &&
      (Number.isNaN(to) || Date.parse(e.time) < to)
  }

  function queryPage(params: URLSearchParams): QueryLogPage {
    const limit = clampInt(params.get('limit'), 1, 200, 100)
    const cursor = params.get('cursor')
    const filtered = queryMatcher(params)
    const matches = (e: QueryLogEntry) => (!cursor || e.id < cursor) && filtered(e)

    const items: QueryLogEntry[] = []
    let more = false
    for (const entry of log) {
      if (!matches(entry)) continue
      if (items.length === limit) {
        more = true
        break
      }
      items.push(entry)
    }
    return { items, nextCursor: more ? (items.at(-1)?.id ?? null) : null }
  }

  // New queries keep coming while a live log is open.
  let watchers = 0
  let lastId = Number(log[0]?.id ?? 1_000_000)
  const liveRand = rng(29)
  function addQueries() {
    const count = 1 + Math.floor(liveRand() * 3)
    for (let i = 0; i < count; i += 1) {
      lastId += 1
      const entry = makeQuery(liveRand, now(), lastId)
      log.unshift(entry)
      const bucket = history.at(-1)
      if (bucket && entry.status === 'blocked') bucket.blocked += 1
      else if (bucket) bucket.allowed += 1
    }
  }

  const live: LiveSource = (url, handlers) => {
    const later = (fn: () => void) => setTimeout(fn, 0)
    if (!session || off || watchers >= MAX_WATCHERS) {
      later(() => {
        handlers.onState('closed')
      })
      return () => undefined
    }
    watchers += 1
    const params = new URL(url, 'http://ruddi.local').searchParams
    const matches = queryMatcher(params)
    // Without `after`, only what comes from now on.
    let after = params.get('after') ?? log[0]?.id ?? ''
    let away = false
    later(() => {
      handlers.onState('open')
    })
    const timer = setInterval(() => {
      if (!session) {
        stop()
        handlers.onState('closed')
        return
      }
      if (off || now() < awayUntil) {
        if (!away) handlers.onState('connecting')
        away = true
        return
      }
      if (away) handlers.onState('open')
      away = false
      addQueries()
      const fresh: QueryLogEntry[] = []
      for (const entry of log) {
        if (entry.id <= after) break
        if (matches(entry)) fresh.push(entry)
      }
      after = log[0]?.id ?? after
      for (const entry of fresh.reverse()) handlers.onEntry(entry)
    }, options.liveMs ?? 1000)
    let stopped = false
    function stop() {
      if (stopped) return
      stopped = true
      clearInterval(timer)
      watchers -= 1
    }
    return stop
  }

  return {
    live,
    liveStreams: () => watchers,
    expireSession() {
      session = null
    },
    resetSetup() {
      session = null
      resources.resetSetup()
    },
    async handle(request) {
      const url = new URL(request.url)
      if (!url.pathname.includes(`${PREFIX}/`)) return null
      if (options.latencyMs) await new Promise((r) => setTimeout(r, options.latencyMs))
      if (off || now() < awayUntil) throw new TypeError('Failed to fetch')
      return route(request, url)
    },
  }
}

function parseBlockingChange(body: unknown): BlockingChange | null {
  if (typeof body !== 'object' || body === null || !('state' in body)) return null
  const { state } = body
  if (state !== 'enabled' && state !== 'paused') return null
  const duration = 'durationSeconds' in body ? body.durationSeconds : null
  if (duration !== null && duration !== undefined && typeof duration !== 'number') return null
  return { state, durationSeconds: duration ?? null }
}

function clampInt(raw: string | null, min: number, max: number, fallback: number): number {
  const value = raw === null ? Number.NaN : Number.parseInt(raw, 10)
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}
