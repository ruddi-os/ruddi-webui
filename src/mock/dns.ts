// SPDX-License-Identifier: AGPL-3.0-or-later
// Upstream servers, how DNS answers, and privacy in the mock. A changed list of
// servers has no health for a few seconds, as the real DNS service needs them.
import type {
  DnsSettings,
  DnsSettingsChange,
  PrivacyChange,
  PrivacySettings,
  Upstream,
  UpstreamPreset,
  Upstreams,
  UpstreamsChange,
} from '../api/types.ts'
import { isReservedName, parseCidr, parseIpv4 } from '../lib/net.ts'
import { isServerProblem, parseServer } from '../lib/upstream.ts'
import { invalid, json, noContent, problem, readObject } from './http.ts'

const HEALTH_AFTER_MS = 3000
const QUAD9 = ['tls://9.9.9.9#dns.quad9.net', 'tls://149.112.112.112#dns.quad9.net']

export const PRESETS: UpstreamPreset[] = [
  { id: 'default', name: 'RuDDI default (Quad9)', blocks: 'malware', servers: QUAD9 },
  { id: 'quad9', name: 'Quad9', blocks: 'malware', servers: QUAD9 },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    blocks: 'nothing',
    servers: ['tls://1.1.1.1#cloudflare-dns.com', 'tls://1.0.0.1#cloudflare-dns.com'],
  },
  {
    id: 'cloudflare-family',
    name: 'Cloudflare for Families',
    blocks: 'family',
    servers: ['tls://1.1.1.3#family.cloudflare-dns.com', 'tls://1.0.0.3#family.cloudflare-dns.com'],
  },
  {
    id: 'dns4eu-unfiltered',
    name: 'DNS4EU unfiltered',
    blocks: 'nothing',
    servers: [
      'tls://86.54.11.100#unfiltered.joindns4.eu',
      'tls://86.54.11.200#unfiltered.joindns4.eu',
    ],
  },
  {
    id: 'dns4eu-protective',
    name: 'DNS4EU protective',
    blocks: 'malware',
    servers: [
      'tls://86.54.11.1#protective.joindns4.eu',
      'tls://86.54.11.201#protective.joindns4.eu',
    ],
  },
  {
    id: 'dns4eu-child',
    name: 'DNS4EU child protection',
    blocks: 'family',
    servers: ['tls://86.54.11.12#child.joindns4.eu', 'tls://86.54.11.212#child.joindns4.eu'],
  },
]

const SERVER_HINT =
  'Give an address, such as 9.9.9.9, tls://9.9.9.9#dns.quad9.net or https://9.9.9.9/dns-query#dns.quad9.net.'

type Errors = [string, string][]

/** Why a server text was refused, in the server's words. */
export function serverError(text: string): string | null {
  const parsed = parseServer(text)
  if (!isServerProblem(parsed)) return null
  if (parsed === 'name')
    return 'Use the server’s address, not its name: RuDDI would need DNS to find it.'
  if (parsed === 'tlsName')
    return 'Add the name its certificate is for after #, such as #dns.quad9.net.'
  return SERVER_HINT
}

/** Made-up but steady numbers for a server. */
function seed(text: string) {
  let n = 0
  for (const c of text) n = (n * 31 + c.charCodeAt(0)) % 1000
  return n
}

/** Addresses in 192.0.2.0/24 and 198.51.100.0/24 never answer. */
export const silent = (ip: string) => ip.startsWith('192.0.2.') || ip.startsWith('198.51.100.')

export function createDns(now: () => number) {
  const bootedAt = now()
  let upstreams = {
    selection: 'fastest' as Upstreams['selection'],
    timeoutMs: 1800,
    servers: QUAD9,
  }
  let changedAt = -Infinity
  let settings: Omit<DnsSettings, 'specialDomains'> & {
    specialDomains: DnsSettings['specialDomains']
  } = {
    responseMode: 'null',
    responseIps: [],
    blockTtlSeconds: 2,
    cnameInspection: true,
    rebindingProtection: true,
    rebindingAllow: [],
    specialDomains: { dohCanary: true, privateRelay: true, resolverArpa: true },
    rateLimitPerMinute: 1000,
    serveStale: true,
    prefetch: true,
    cacheEntries: 10_000,
    keepCache: 'auto',
    serveStaleMaxSeconds: 86_400,
    cacheMinTtlSeconds: 0,
    cacheMaxTtlSeconds: 86_400,
    cacheMaxNegativeTtlSeconds: 3600,
    cacheExclude: [],
    localDomain: 'home.arpa',
    allowLocalNetworks: true,
    allowClients: ['192.168.0.0/16', '10.0.0.0/8', '172.16.0.0/12', 'fd00::/8'],
    trustedRouters: [],
  }
  let privacy: Omit<PrivacySettings, 'inUse'> = {
    level: 'full',
    queryDays: 0,
    statsDays: 365,
    maxMib: 0,
    excludeClients: [],
    excludeDomains: [],
  }

  function server(text: string): Upstream {
    const parsed = parseServer(text)
    const p = isServerProblem(parsed)
      ? { protocol: 'udp' as const, ip: text, port: 53, tlsName: null, path: null }
      : parsed
    const n = seed(text)
    const minutes = Math.max(0, (now() - Math.max(bootedAt - 3_600_000, changedAt)) / 60_000)
    return {
      server: text,
      ...p,
      status:
        now() - changedAt < HEALTH_AFTER_MS
          ? null
          : silent(p.ip)
            ? {
                healthy: false,
                latencyMs: null,
                answered: 0,
                failed: Math.round(minutes * 3),
                lastError: 'No answer in time',
              }
            : {
                healthy: true,
                latencyMs: 9 + (n % 30),
                answered: Math.round(minutes * (40 + (n % 20))),
                failed: n % 3,
                lastError: null,
              },
    }
  }

  const upstreamsView = (): Upstreams => ({
    selection: upstreams.selection,
    timeoutMs: upstreams.timeoutMs,
    isDefault: upstreams.servers.join() === QUAD9.join(),
    servers: upstreams.servers.map(server),
    presets: PRESETS,
  })

  async function changeUpstreams(request: Request): Promise<Response> {
    const body = (await readObject(request)) as UpstreamsChange | null
    if (!body) return problem(400, 'Expected a JSON object')
    const errors: Errors = []
    const servers = body.servers?.map((s) => s.trim())
    if (servers) {
      if (servers.length < 1 || servers.length > 16)
        errors.push(['/servers', 'Give 1 to 16 servers.'])
      servers.forEach((text, i) => {
        const error = serverError(text)
        if (error) errors.push([`/servers/${String(i)}`, error])
        else if (servers.indexOf(text) !== i)
          errors.push([`/servers/${String(i)}`, 'This server is listed twice.'])
      })
    }
    // The body is whatever the client sent, whatever its type says.
    const selection: unknown = body.selection
    if (selection !== undefined && selection !== 'fastest' && selection !== 'failover') {
      errors.push(['/selection', 'Use fastest or failover.'])
    }
    if (body.timeoutMs !== undefined && (body.timeoutMs < 300 || body.timeoutMs > 10_000)) {
      errors.push(['/timeoutMs', 'Give 300 to 10000 ms.'])
    }
    if (errors.length) return invalid(errors)
    if (servers && servers.join() !== upstreams.servers.join()) changedAt = now()
    upstreams = {
      selection: body.selection ?? upstreams.selection,
      timeoutMs: body.timeoutMs ?? upstreams.timeoutMs,
      servers: servers ?? upstreams.servers,
    }
    return json(upstreamsView())
  }

  async function test(request: Request): Promise<Response> {
    const body = await readObject(request)
    const text = typeof body?.server === 'string' ? body.server.trim() : ''
    const error = serverError(text)
    if (error) return invalid([['/server', error]])
    const parsed = parseServer(text)
    if (isServerProblem(parsed)) return invalid([['/server', SERVER_HINT]])
    if (silent(parsed.ip)) {
      return json({
        works: false,
        latencyMs: upstreams.timeoutMs,
        error: `No answer in ${String(upstreams.timeoutMs / 1000)} s`,
      })
    }
    return json({
      works: true,
      latencyMs: 25 + (seed(text) % 40) + (parsed.protocol === 'udp' ? 0 : 30),
      error: null,
    })
  }

  async function changeSettings(request: Request): Promise<Response> {
    const body = (await readObject(request)) as DnsSettingsChange | null
    if (!body) return problem(400, 'Expected a JSON object')
    const errors: Errors = []
    const next = {
      ...settings,
      ...body,
      specialDomains: { ...settings.specialDomains, ...body.specialDomains },
    }
    const modes = ['null', 'nxdomain', 'nodata', 'refused', 'ip']
    if (!modes.includes(next.responseMode))
      errors.push(['/responseMode', 'Use null, nxdomain, nodata, refused or ip.'])
    next.responseIps.forEach((ip, i) => {
      if (!parseIpv4(ip) && !ip.includes(':'))
        errors.push([`/responseIps/${String(i)}`, `"${ip}" is not an address.`])
    })
    if (next.responseMode === 'ip' && next.responseIps.length === 0) {
      errors.push(['/responseIps', 'Give the address that blocked names get.'])
    }
    if (next.blockTtlSeconds < 0 || next.blockTtlSeconds > 86_400)
      errors.push(['/blockTtlSeconds', 'Give 0 to 86400 seconds.'])
    if (next.rateLimitPerMinute < 0 || next.rateLimitPerMinute > 1_000_000) {
      errors.push(['/rateLimitPerMinute', 'Give 0 to 1000000.'])
    }
    if (next.cacheEntries < 0 || next.cacheEntries > 1_000_000)
      errors.push(['/cacheEntries', 'Give 0 to 1000000.'])
    const times = [
      ['cacheMinTtlSeconds', 0, 3600],
      ['cacheMaxTtlSeconds', 60, 604_800],
      ['cacheMaxNegativeTtlSeconds', 0, 86_400],
      ['serveStaleMaxSeconds', 60, 604_800],
    ] as const
    for (const [field, low, high] of times) {
      const value = next[field]
      if (!Number.isInteger(value) || value < low || value > high)
        errors.push([`/${field}`, `Give ${String(low)} to ${String(high)} seconds.`])
    }
    if (next.cacheMinTtlSeconds > next.cacheMaxTtlSeconds) {
      errors.push([
        body.cacheMinTtlSeconds === undefined ? '/cacheMaxTtlSeconds' : '/cacheMinTtlSeconds',
        'The shortest time is longer than the longest one.',
      ])
    }
    if (next.cacheExclude.length > 256) errors.push(['/cacheExclude', 'Give at most 256 domains.'])
    next.cacheExclude.forEach((d, i) => {
      if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.?$/i.test(d))
        errors.push([`/cacheExclude/${String(i)}`, `"${d}" is not a domain name.`])
    })
    next.cacheExclude = [
      ...new Set(next.cacheExclude.map((d) => d.toLowerCase().replace(/\.$/, ''))),
    ]
    if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(next.localDomain)) {
      errors.push(['/localDomain', `"${next.localDomain}" is not a domain name.`])
    } else if (isReservedName(next.localDomain)) {
      errors.push(['/localDomain', `"${next.localDomain}" is a reserved name.`])
    }
    if (next.allowClients.length === 0) errors.push(['/allowClients', 'Give at least one network.'])
    next.allowClients.forEach((net, i) => {
      if (!parseCidr(net) && !/^[0-9a-f:]+\/\d{1,3}$/i.test(net)) {
        errors.push([
          `/allowClients/${String(i)}`,
          `"${net}" is not a network such as 192.168.0.0/16.`,
        ])
      }
    })
    next.trustedRouters.forEach((ip, i) => {
      if (!parseIpv4(ip))
        errors.push([`/trustedRouters/${String(i)}`, `"${ip}" is not an address.`])
    })
    if (errors.length) return invalid(errors)
    settings = next
    return json(settings)
  }

  function privacyView(): PrivacySettings {
    return {
      ...privacy,
      inUse: {
        queryDays:
          privacy.level === 'full' || privacy.level.startsWith('hide') ? privacy.queryDays || 7 : 0,
        statsDays: privacy.level === 'off' ? 0 : privacy.statsDays,
        maxMib: privacy.maxMib || 64,
      },
    }
  }

  async function changePrivacy(request: Request): Promise<Response> {
    const body = (await readObject(request)) as PrivacyChange | null
    if (!body) return problem(400, 'Expected a JSON object')
    const errors: Errors = []
    const next = { ...privacy, ...body }
    const levels = ['full', 'hide_clients', 'hide_domains', 'totals', 'off']
    if (!levels.includes(next.level))
      errors.push(['/level', 'Use full, hide_clients, hide_domains, totals or off.'])
    if (next.queryDays < 0 || next.queryDays > 3650)
      errors.push(['/queryDays', 'Give 0 to 3650 days.'])
    if (next.statsDays < 1 || next.statsDays > 3650)
      errors.push(['/statsDays', 'Give 1 to 3650 days.'])
    if (next.maxMib !== 0 && (next.maxMib < 8 || next.maxMib > 65_536))
      errors.push(['/maxMib', 'Give 0, or 8 to 65536 MiB.'])
    next.excludeClients.forEach((c, i) => {
      if (!parseIpv4(c) && !parseCidr(c) && !c.includes(':')) {
        errors.push([`/excludeClients/${String(i)}`, `"${c}" is not an address or a network.`])
      }
    })
    next.excludeDomains.forEach((d, i) => {
      if (!/^[a-z0-9*]([a-z0-9.-]*[a-z0-9])?$/i.test(d))
        errors.push([`/excludeDomains/${String(i)}`, `"${d}" is not a domain name.`])
    })
    if (errors.length) return invalid(errors)
    privacy = next
    return json(privacyView())
  }

  return {
    /** The servers in use, for the lookup tool. */
    servers: () => upstreams.servers,
    blockTtl: () => settings.blockTtlSeconds,
    restore(next: { blockTtlSeconds?: number; servers?: string[] }) {
      if (next.blockTtlSeconds !== undefined)
        settings = { ...settings, blockTtlSeconds: next.blockTtlSeconds }
      if (next.servers?.length && next.servers.join() !== upstreams.servers.join()) {
        upstreams = { ...upstreams, servers: next.servers }
        changedAt = now()
      }
    },
    async route(method: string, path: string, request: Request, admin: boolean) {
      const areas = ['/upstreams', '/dns/', '/privacy']
      if (!areas.some((a) => path.startsWith(a))) return null
      if (method !== 'GET' && !admin) return problem(403, 'Read-only role')
      switch (`${method} ${path}`) {
        case 'GET /upstreams':
          return json(upstreamsView())
        case 'PATCH /upstreams':
          return changeUpstreams(request)
        case 'POST /upstreams/test':
          return test(request)
        case 'GET /dns/settings':
          return json(settings)
        case 'PATCH /dns/settings':
          return changeSettings(request)
        case 'POST /dns/flush-cache':
          return noContent()
        case 'GET /privacy':
          return json(privacyView())
        case 'PATCH /privacy':
          return changePrivacy(request)
      }
      return null
    },
  }
}
