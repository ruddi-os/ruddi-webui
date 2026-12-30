// SPDX-License-Identifier: AGPL-3.0-or-later
// Deterministic fake data for the mock API. A seeded generator keeps tests stable
// and gives the demo a believable home network.
import type {
  Diagnostic,
  HistoryBucket,
  ListSubscription,
  QueryLogEntry,
  QueryStatus,
  UpdateStatus,
} from '../api/types.ts'

/** Small seeded PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = <T>(rand: () => number, items: readonly T[]): T => {
  const item = items[Math.floor(rand() * items.length)]
  if (item === undefined) throw new Error('pick from empty list')
  return item
}

export const CLIENTS = [
  { ip: '192.168.1.20', name: 'living-room-tv.home.arpa', weight: 9 },
  { ip: '192.168.1.21', name: 'annas-phone.home.arpa', weight: 7 },
  { ip: '192.168.1.22', name: 'work-laptop.home.arpa', weight: 8 },
  { ip: '192.168.1.23', name: 'kitchen-speaker.home.arpa', weight: 4 },
  { ip: '192.168.1.30', name: 'nas.home.arpa', weight: 3 },
  { ip: '192.168.1.41', name: 'thermostat.home.arpa', weight: 2 },
  { ip: '192.168.1.57', name: null, weight: 2 },
  { ip: 'fd00::1c4', name: 'tablet.home.arpa', weight: 3 },
] as const

export const ALLOWED_DOMAINS = [
  'www.example.com',
  'api.weather.example',
  'connectivity-check.example.net',
  'time.cloudflare.com',
  'mail.example.org',
  'cdn.video.example',
  'updates.example-os.org',
  'codeberg.org',
  'news.example.fi',
  'maps.example.com',
  'nas.home.arpa',
  'printer.home.arpa',
] as const

export const BLOCKED = [
  {
    qname: 'ads.tracker.example',
    reason: { kind: 'list', listId: 'l1', listName: 'StevenBlack hosts' },
  },
  {
    qname: 'telemetry.tv-vendor.example',
    reason: { kind: 'list', listId: 'l2', listName: 'Smart-TV telemetry' },
  },
  { qname: 'metrics.app.example', reason: { kind: 'list', listId: 'l3', listName: 'HaGeZi Pro' } },
  { qname: 'pixel.social.example', reason: { kind: 'regex', rule: '^pixel\\.' } },
  {
    qname: 'shop.example.com',
    reason: {
      kind: 'cname',
      cnameTarget: 'collect.tracker.example',
      listId: 'l1',
      listName: 'StevenBlack hosts',
    },
  },
  { qname: 'use-application-dns.net', reason: { kind: 'special' } },
  { qname: 'beacon.example.net', reason: { kind: 'denylist', rule: 'beacon.example.net' } },
] as const satisfies readonly { qname: string; reason: QueryLogEntry['reason'] }[]

const QTYPES = ['A', 'A', 'A', 'AAAA', 'AAAA', 'HTTPS', 'PTR', 'TXT', 'SRV'] as const
const UPSTREAMS = ['dns.quad9.net (DoT)', 'cloudflare-dns.com (DoH)'] as const

function weightedClient(rand: () => number) {
  const total = CLIENTS.reduce((sum, c) => sum + c.weight, 0)
  let roll = rand() * total
  for (const client of CLIENTS) {
    roll -= client.weight
    if (roll <= 0) return client
  }
  return CLIENTS[0]
}

/** Query log, newest first. Ids are zero-padded so they sort like the real keyset ids. */
export function makeQueryLog(now: number, count: number, seed = 7): QueryLogEntry[] {
  const rand = rng(seed)
  const entries: QueryLogEntry[] = []
  let t = now
  for (let i = 0; i < count; i += 1) {
    t -= Math.floor(rand() * 9000) + 200
    entries.push(makeQuery(rand, t, 1_000_000 + count - i))
  }
  return entries
}

/** One made-up query at `time`; ids are zero-padded so that they sort as text. */
export function makeQuery(rand: () => number, time: number, id: number): QueryLogEntry {
  const client = weightedClient(rand)
  const roll = rand()
  let status: QueryStatus
  let qname: string
  let reason: QueryLogEntry['reason'] = null
  if (roll < 0.22) {
    const blocked = pick(rand, BLOCKED)
    status = 'blocked'
    qname = blocked.qname
    reason = { ...blocked.reason }
  } else if (roll < 0.225) {
    status = 'rate_limited'
    qname = pick(rand, ALLOWED_DOMAINS)
    reason = { kind: 'rate_limit' }
  } else {
    qname = pick(rand, ALLOWED_DOMAINS)
    status = qname.endsWith('.home.arpa') ? 'local' : rand() < 0.45 ? 'cached' : 'forwarded'
  }
  const forwarded = status === 'forwarded'
  return {
    id: String(id).padStart(10, '0'),
    time: new Date(time).toISOString(),
    client: { ip: client.ip, name: client.name },
    qname,
    qtype: status === 'blocked' && qname === 'use-application-dns.net' ? 'A' : pick(rand, QTYPES),
    status,
    reason,
    upstream: forwarded ? pick(rand, UPSTREAMS) : null,
    latencyMs: forwarded
      ? Math.round((8 + rand() * 40) * 10) / 10
      : status === 'cached'
        ? 0.2
        : 0.1,
    rcode: status === 'blocked' ? 'NXDOMAIN' : status === 'rate_limited' ? 'REFUSED' : 'NOERROR',
    dnssec: forwarded ? (rand() < 0.6 ? 'secure' : 'insecure') : 'unknown',
  }
}

/** 24 hourly buckets ending at the current hour, shaped like a household day. */
export function makeHistory(now: number, seed = 11): HistoryBucket[] {
  const rand = rng(seed)
  const hourMs = 3_600_000
  const currentHour = Math.floor(now / hourMs) * hourMs
  const buckets: HistoryBucket[] = []
  for (let i = 23; i >= 0; i -= 1) {
    const start = currentHour - i * hourMs
    const localHour = new Date(start).getHours()
    // Quiet at night, busy in the evening.
    const activity = 0.25 + 0.75 * Math.max(0, Math.sin(((localHour - 6) / 24) * Math.PI * 2 - 0.4))
    const total = Math.round(400 + activity * 2600 + rand() * 300)
    const blocked = Math.round(total * (0.14 + rand() * 0.1))
    buckets.push({ start: new Date(start).toISOString(), allowed: total - blocked, blocked })
  }
  return buckets
}

export function makeLists(now: number): ListSubscription[] {
  const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString()
  return [
    {
      id: 'l1',
      name: 'StevenBlack hosts',
      url: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
      kind: 'block',
      enabled: true,
      groups: ['default'],
      health: {
        state: 'ok',
        lastSuccess: ago(3),
        entries: 79_412,
        invalidLines: 0,
        lastError: null,
      },
    },
    {
      id: 'l3',
      name: 'HaGeZi Pro',
      url: 'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/pro.txt',
      kind: 'block',
      enabled: true,
      groups: ['default', 'kids'],
      health: {
        state: 'ok',
        lastSuccess: ago(3),
        entries: 214_870,
        invalidLines: 12,
        lastError: null,
      },
    },
    {
      id: 'l2',
      name: 'Smart-TV telemetry',
      url: 'https://lists.example.org/smart-tv.txt',
      kind: 'block',
      enabled: true,
      groups: ['default'],
      health: {
        state: 'error',
        lastSuccess: ago(52),
        entries: 1_206,
        invalidLines: 0,
        lastError: 'HTTP 503 from lists.example.org',
      },
    },
    {
      id: 'l4',
      name: 'Banking and school sites',
      url: 'https://lists.example.org/allow-essentials.txt',
      kind: 'allow',
      enabled: true,
      groups: ['default', 'kids'],
      health: { state: 'ok', lastSuccess: ago(3), entries: 143, invalidLines: 0, lastError: null },
    },
    {
      id: 'l5',
      name: 'Gambling',
      url: 'https://lists.example.org/gambling.txt',
      kind: 'block',
      enabled: false,
      groups: ['kids'],
      health: { state: 'pending', lastSuccess: null, entries: 0, invalidLines: 0, lastError: null },
    },
  ]
}

export function makeDiagnostics(now: number): Diagnostic[] {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
  return [
    {
      id: 'd1',
      severity: 'error',
      code: 'list_update_failed',
      message:
        'Smart-TV telemetry: HTTP 503 from lists.example.org. Using the copy from 2 days ago.',
      since: ago(52 * 60),
    },
    {
      id: 'd2',
      severity: 'warning',
      code: 'under_voltage',
      message: 'Under-voltage was detected 3 times in the last hour. Use a 5 V / 3 A power supply.',
      since: ago(35),
    },
    {
      id: 'd3',
      severity: 'info',
      code: 'clients_rate_limited',
      message: '192.168.1.57 sent more than 1000 queries in 60 seconds and was rate limited.',
      since: ago(12),
    },
  ]
}

export function makeUpdates(now: number): UpdateStatus {
  const ago = (days: number) => new Date(now - days * 86_400_000).toISOString()
  return {
    channel: 'stable',
    mode: 'install',
    phase: 'idle',
    percent: null,
    message: null,
    configured: true,
    current: { slot: 'b', version: '2026.12.1' },
    other: { slot: 'a', version: '2026.11.2', bootable: true },
    available: {
      version: '2026.12.2',
      security: true,
      summary: 'Fixes a security problem in the DNS server.',
      notesUrl: 'https://example.org/ruddi/releases/2026.12.2',
      sizeBytes: 47_185_920,
      failedBefore: false,
    },
    lastCheck: ago(0.1),
    lastCheckError: null,
    nextCheck: ago(-0.6),
    history: [
      {
        version: '2026.12.1',
        fromVersion: '2026.12.0',
        installedAt: ago(9),
        result: 'committed',
        reason: null,
      },
      {
        version: '2026.12.0',
        fromVersion: '2026.11.2',
        installedAt: ago(16),
        result: 'rolled_back',
        reason: 'The DNS server did not answer after the restart.',
      },
      {
        version: '2026.11.2',
        fromVersion: '2026.11.1',
        installedAt: ago(30),
        result: 'committed',
        reason: null,
      },
    ],
  }
}
