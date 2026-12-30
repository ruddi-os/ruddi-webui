// SPDX-License-Identifier: AGPL-3.0-or-later
// The DHCP server in the mock. It is off at first, as on a new device. Turned on,
// it looks for another server for a few seconds; the first look finds the router's,
// and a look asked for by hand finds none, as if the owner had turned the router's
// DHCP off in between. Then it serves a handful of made-up devices.
import type {
  Dhcp,
  DhcpHost,
  DhcpHostInput,
  DhcpLease,
  DhcpOption,
  DhcpScope,
  DhcpScopeState,
  UnknownDevice,
} from '../api/types.ts'
import { inNetwork, ipv4Number, parseCidr, parseIpv4, withoutPrefix } from '../lib/net.ts'
import { invalid, json, noContent, problem, readObject } from './http.ts'
import type { Settings } from './network.ts'

/** The server needs a moment to start, then looks for others this long. */
const START_MS = 1500
const CHECK_MS = 6000
const DAY = 86_400
const MAX_RANGE = 4096
/** Options that have a setting of their own. */
const OWN_SETTING = new Set([1, 3, 6, 15, 42, 51, 54, 58, 59, 80, 119])
const OPTION_TYPES = ['text', 'ip', 'hex', 'bool', 'u8', 'u16', 'u32'] as const

type Errors = [string, string][]
type Scope = Omit<DhcpScope, 'deviceAddressFixed' | 'status'>
type Host = Omit<DhcpHost, 'id'>

interface NetworkSide {
  stored: () => Settings
  isPending: () => boolean
  addressesOn: (name: 'ethernet' | 'wifi') => string[]
  setGuard: (guard: (before: Settings, after: Settings) => Response | null) => void
}

/** Devices on the made-up network, in the order they asked for an address. */
const DEVICES = [
  { mac: 'a8:23:fe:10:22:01', hostname: 'LG-webOS-TV', vendorClass: null },
  { mac: '5e:1a:9c:33:02:7d', hostname: 'Annas-iPhone', vendorClass: null },
  { mac: '3c:52:82:4a:19:c0', hostname: 'WORK-LAPTOP', vendorClass: 'MSFT 5.0' },
  { mac: 'f4:f5:d8:0b:6e:12', hostname: 'kitchen-speaker', vendorClass: null },
  { mac: '18:b4:30:5c:aa:41', hostname: 'thermostat', vendorClass: 'udhcp 1.36.1' },
  { mac: '9a:7e:01:c4:88:23', hostname: 'Galaxy-Tab', vendorClass: 'android-dhcp-14' },
] as const
/** Turned away while only known devices get an address. */
const STRANGER = { mac: '06:8d:1e:f2:47:9b', hostname: 'Pixel-8', vendorClass: 'android-dhcp-15' }

const isText = (v: unknown): v is string => typeof v === 'string'
const textList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter(isText).map((t) => t.trim()) : []
const nameOf = (hostname: string) =>
  hostname
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 63)
const macKey = (mac: string) => mac.trim().toLowerCase().replaceAll('-', ':')
const hostId = (h: Host) => `h-${h.mac.replaceAll(':', '')}-${h.ip ?? 'range'}`

export function createDhcp(now: () => number, network: NetworkSide, serving: boolean) {
  const bootedAt = now()
  let enabled = serving
  let ignoreOtherServers = false
  /** When the server started, and when it last began to look for other servers. */
  let startedAt = serving ? bootedAt - 3_600_000 : 0
  let checkFrom = startedAt
  /** Whether the router still hands out addresses. */
  let routerServes = !serving
  const scopes: Scope[] = serving
    ? [
        {
          name: 'lan',
          interface: 'ethernet',
          subnet: '192.168.1.0/24',
          rangeStart: '192.168.1.100',
          rangeEnd: '192.168.1.199',
          exclude: [],
          router: '192.168.1.1',
          dnsServers: [],
          domain: null,
          search: [],
          ntpServers: [],
          leaseSeconds: DAY,
          knownClientsOnly: false,
          rapidCommit: true,
          options: [],
        },
      ]
    : []
  let hosts: Host[] = serving ? [{ mac: 'b8:27:eb:6d:30:0a', name: 'nas', ip: '192.168.1.30' }] : []
  const forgotten = new Set<string>()

  // A DHCP server that moves away from its network takes the whole network down.
  network.setGuard((before, after) => {
    const lost = scopes.find((s) => enabled && fixedIn(s, before) && fixedIn(s, after) === false)
    return lost
      ? problem(
          409,
          `This device is the DHCP server of ${lost.subnet} and needs a fixed address there`,
          {},
          undefined,
          'Turn DHCP off first.',
        )
      : null
  })

  /** Whether the device has a fixed address of its own in the scope's network. */
  function fixedIn(s: Scope, settings: Settings = network.stored()): boolean | null {
    const own =
      s.interface === 'ethernet'
        ? settings.ethernet
        : s.interface === 'wifi'
          ? settings.wifi.enabled
            ? settings.wifi
            : null
          : undefined
    if (own === undefined) return null
    return Boolean(
      own?.mode === 'static' && own.address && inNetwork(withoutPrefix(own.address), s.subnet),
    )
  }

  const running = () => enabled && now() - startedAt >= START_MS

  function serverIp(s: Scope): string | null {
    if (s.interface !== 'ethernet' && s.interface !== 'wifi') return null
    const own = network.addressesOn(s.interface).find((a) => inNetwork(withoutPrefix(a), s.subnet))
    return own ? withoutPrefix(own) : null
  }

  function state(s: Scope): DhcpScopeState {
    if (s.interface !== 'ethernet' && s.interface !== 'wifi') return 'no_interface'
    if (!serverIp(s)) return 'no_address'
    if (now() - checkFrom < START_MS + CHECK_MS) return 'checking'
    return routerServes && !ignoreOtherServers ? 'other_server' : 'active'
  }

  /** Addresses of the range that devices can get, in order. */
  function pool(s: Scope, withHosts = true): string[] {
    const first = ipv4Number(s.rangeStart) ?? 0
    const last = ipv4Number(s.rangeEnd) ?? -1
    const left = new Set<number>()
    for (const item of s.exclude) {
      const [a = '', b = a] = item.split('-')
      for (let n = ipv4Number(a) ?? 0; n <= (ipv4Number(b) ?? -1); n++) left.add(n)
    }
    if (withHosts) for (const h of hosts) if (h.ip) left.add(ipv4Number(h.ip) ?? -1)
    const out: string[] = []
    for (let n = first; n <= last && out.length < MAX_RANGE; n++) {
      if (!left.has(n))
        out.push([24, 16, 8, 0].map((k) => String(Math.floor(n / 2 ** k) % 256)).join('.'))
    }
    return out
  }

  function leasesOf(s: Scope): DhcpLease[] {
    if (!running() || state(s) !== 'active') return []
    const since = Math.max(checkFrom + START_MS + CHECK_MS, bootedAt - 6 * 3_600_000)
    const at = (ms: number) => new Date(ms).toISOString()
    const known = new Map(hosts.map((h) => [h.mac, h]))
    const out: DhcpLease[] = []
    // Known devices with a fixed address in this network.
    for (const h of hosts) {
      if (!h.ip || !inNetwork(h.ip, s.subnet)) continue
      out.push({
        ip: h.ip,
        mac: h.mac,
        hostname: h.name,
        name: h.name,
        vendorClass: null,
        scope: s.name,
        fixed: true,
        state: 'active',
        expires: at(now() + s.leaseSeconds * 500),
        firstSeen: at(since),
        lastSeen: at(now() - 60_000),
      })
    }
    // Each device keeps the address it got first, unless a known device has it now.
    const range = pool(s, false)
    const held = new Set(hosts.map((h) => h.ip))
    DEVICES.forEach((d, i) => {
      const host = known.get(d.mac)
      if (host?.ip) return
      if (s.knownClientsOnly && !host) return
      const ip = range[i]
      if (!ip || held.has(ip)) return
      const ended = d.hostname === 'Galaxy-Tab'
      out.push({
        ip,
        mac: d.mac,
        hostname: d.hostname,
        name: host?.name ?? nameOf(d.hostname),
        vendorClass: d.vendorClass,
        scope: s.name,
        fixed: false,
        state: ended ? 'expired' : 'active',
        expires: at(
          ended ? now() - 2 * 3_600_000 : now() + (s.leaseSeconds - 600 * (i + 1)) * 1000,
        ),
        firstSeen: at(since + i * 40_000),
        lastSeen: at(ended ? now() - (s.leaseSeconds + 7200) * 1000 : now() - i * 90_000),
      })
    })
    return out.filter((l) => !forgotten.has(l.ip))
  }

  function scopeView(s: Scope): DhcpScope {
    const ip = serverIp(s)
    const leases = leasesOf(s)
    return {
      ...s,
      deviceAddressFixed: fixedIn(s),
      status: running()
        ? {
            state: state(s),
            since: new Date(checkFrom + START_MS + CHECK_MS).toISOString(),
            device: s.interface === 'ethernet' ? 'eth0' : s.interface === 'wifi' ? 'wlan0' : null,
            serverIp: ip,
            poolSize: pool(s).length,
            poolUsed: leases.filter((l) => !l.fixed && l.state === 'active').length,
            fixedUsed: leases.filter((l) => l.fixed).length,
            poolFull: false,
            otherServers: state(s) === 'other_server' && s.router ? [s.router] : [],
            lastCheck:
              now() - checkFrom >= START_MS + CHECK_MS
                ? new Date(checkFrom + START_MS + CHECK_MS).toISOString()
                : null,
          }
        : null,
    }
  }

  function view(): Dhcp {
    const strangers: UnknownDevice[] = running()
      ? scopes
          .filter((s) => s.knownClientsOnly && state(s) === 'active')
          .filter(() => !hosts.some((h) => h.mac === STRANGER.mac))
          .map((s) => ({
            ...STRANGER,
            scope: s.name,
            firstSeen: new Date(now() - 20 * 60_000).toISOString(),
            lastSeen: new Date(now() - 30_000).toISOString(),
          }))
      : []
    return {
      enabled,
      running: running(),
      ignoreOtherServers,
      scopes: scopes.map(scopeView),
      unknownDevices: strangers,
    }
  }

  async function update(request: Request): Promise<Response> {
    const body = (await readObject(request)) as Partial<Record<keyof Dhcp, unknown>> | null
    if (!body) return problem(400, 'Expected a JSON object')
    if (body.enabled === true && !enabled) {
      if (network.isPending()) {
        return problem(
          409,
          'The new network settings are not confirmed yet',
          {},
          undefined,
          'Confirm them first, so that they stay.',
        )
      }
      if (scopes.length === 0) return problem(409, 'Add a network with its address range first')
      const loose = scopes.find((s) => fixedIn(s) === false)
      if (loose) {
        return problem(
          409,
          `This device needs a fixed address in ${loose.subnet} first`,
          {},
          undefined,
          'Set it in the network settings.',
        )
      }
      startedAt = now()
      checkFrom = now()
    }
    if (typeof body.enabled === 'boolean') enabled = body.enabled
    if (typeof body.ignoreOtherServers === 'boolean') ignoreOtherServers = body.ignoreOtherServers
    return json(view())
  }

  function address(errors: Errors, pointer: string, text: unknown): string | null {
    if (isText(text) && parseIpv4(text.trim())) return text.trim()
    errors.push([pointer, 'Enter an IPv4 address such as 192.168.1.100.'])
    return null
  }

  function checkScope(body: Record<string, unknown>, replacing: Scope | null): Response | Scope {
    const errors: Errors = []
    const name = isText(body.name) ? body.name.trim() : ''
    if (!/^[a-z0-9_-]{1,32}$/.test(name))
      errors.push(['/name', 'Use lowercase letters, digits, - and _.'])
    else if (scopes.some((s) => s !== replacing && s.name === name))
      errors.push(['/name', `"${name}" is used twice.`])
    const iface = isText(body.interface) ? body.interface.trim() : ''
    if (!iface || iface.length > 15) errors.push(['/interface', 'Choose the interface.'])
    else if (scopes.some((s) => s !== replacing && s.interface === iface)) {
      errors.push(['/interface', `"${iface}" already has a network.`])
    }
    const subnet = isText(body.subnet) ? body.subnet.trim() : ''
    const net = parseCidr(subnet)
    if (!net || net.prefix < 8 || net.prefix > 30) {
      errors.push(['/subnet', `"${subnet}" is not a network such as "192.168.1.0/24".`])
    } else {
      const other = scopes.find(
        (s) =>
          s !== replacing &&
          (inNetwork(withoutPrefix(s.subnet), subnet) ||
            inNetwork(withoutPrefix(subnet), s.subnet)),
      )
      if (other) errors.push(['/subnet', `Overlaps ${other.subnet} of network "${other.name}".`])
    }
    const start = address(errors, '/rangeStart', body.rangeStart)
    const end = address(errors, '/rangeEnd', body.rangeEnd)
    const router = body.router === null ? null : address(errors, '/router', body.router)
    const inside = (pointer: string, ip: string | null) => {
      if (ip && net && !inNetwork(ip, subnet))
        errors.push([pointer, `${ip} is not a device address in the subnet.`])
    }
    inside('/rangeStart', start)
    inside('/rangeEnd', end)
    inside('/router', router)
    if (start && end) {
      const size = (ipv4Number(end) ?? 0) - (ipv4Number(start) ?? 0) + 1
      if (size < 1) errors.push(['/rangeStart', `${start} comes after ${end}.`])
      else if (size > MAX_RANGE)
        errors.push(['/rangeEnd', `At most ${String(MAX_RANGE)} addresses in the range.`])
    }
    const exclude = textList(body.exclude)
    for (const item of exclude) {
      if (!item.split('-').every((p) => parseIpv4(p.trim()))) {
        errors.push([
          '/exclude',
          `${item} is not an address or a range such as 192.168.1.150-192.168.1.160.`,
        ])
      }
    }
    const dnsServers = textList(body.dnsServers)
    const ntpServers = textList(body.ntpServers)
    for (const ip of dnsServers)
      if (!parseIpv4(ip)) errors.push(['/dnsServers', `"${ip}" is not an IPv4 address.`])
    for (const ip of ntpServers)
      if (!parseIpv4(ip)) errors.push(['/ntpServers', `"${ip}" is not an IPv4 address.`])
    const domain = isText(body.domain) && body.domain.trim() ? body.domain.trim() : null
    if (domain && !/^[a-z0-9.-]+$/i.test(domain))
      errors.push(['/domain', `"${domain}" is not a domain name.`])
    const lease = typeof body.leaseSeconds === 'number' ? body.leaseSeconds : DAY
    if (!Number.isInteger(lease) || lease < 120 || lease > 365 * DAY) {
      errors.push(['/leaseSeconds', 'Give 2 minutes to a year.'])
    }
    const options: DhcpOption[] = []
    for (const o of Array.isArray(body.options) ? (body.options as Partial<DhcpOption>[]) : []) {
      const code = typeof o.code === 'number' ? o.code : 0
      const type = OPTION_TYPES.find((t) => t === o.type)
      if (code < 1 || code > 254 || !type || !isText(o.value) || !o.value.trim()) {
        errors.push(['/options', 'Give each option a code from 1 to 254, a type and a value.'])
      } else if (OWN_SETTING.has(code)) {
        errors.push(['/options', `Option ${String(code)} has a setting of its own.`])
      } else if (options.some((p) => p.code === code)) {
        errors.push(['/options', `Option ${String(code)} is set twice.`])
      } else options.push({ code, type, value: o.value.trim() })
    }
    if (errors.length) return invalid(errors)
    return {
      name,
      interface: iface,
      subnet,
      rangeStart: start ?? '',
      rangeEnd: end ?? '',
      exclude,
      router,
      dnsServers,
      domain,
      search: textList(body.search),
      ntpServers,
      leaseSeconds: lease,
      knownClientsOnly: body.knownClientsOnly === true,
      rapidCommit: body.rapidCommit !== false,
      options,
    }
  }

  /** Fixed addresses that a set of networks would leave outside all of them. */
  function stranded(after: Scope[]): Response | null {
    const left = hosts.filter((h) => h.ip && !after.some((s) => inNetwork(h.ip ?? '', s.subnet)))
    if (!left.length) return null
    return problem(
      409,
      'Devices have a fixed address in this network',
      {},
      undefined,
      `Change or remove their fixed addresses first: ${left.map((h) => h.name ?? h.mac).join(', ')}.`,
    )
  }

  async function saveScope(request: Request, name: string | null): Promise<Response> {
    const body = await readObject(request)
    if (!body) return problem(400, 'Expected a JSON object')
    const at = name === null ? -1 : scopes.findIndex((s) => s.name === name)
    const old = scopes[at] ?? null
    if (name !== null && !old) return problem(404, 'No such network')
    const checked = checkScope(body, old)
    if (checked instanceof Response) return checked
    const after = old ? scopes.map((s) => (s === old ? checked : s)) : [...scopes, checked]
    const refused = stranded(after)
    if (refused) return refused
    if (enabled && fixedIn(checked) === false && !(old && fixedIn(old) === false)) {
      return invalid([['/subnet', 'This device has no fixed address in this network.']])
    }
    if (old) scopes[at] = checked
    else scopes.push(checked)
    return json(scopeView(checked), old ? 200 : 201)
  }

  function removeScope(name: string): Response {
    const at = scopes.findIndex((s) => s.name === name)
    if (at < 0) return problem(404, 'No such network')
    const after = scopes.filter((_, i) => i !== at)
    if (enabled && after.length === 0)
      return problem(409, 'Turn DHCP off before you remove its last network')
    const refused = stranded(after)
    if (refused) return refused
    scopes.splice(at, 1)
    return noContent()
  }

  async function saveHost(request: Request, id: string | null): Promise<Response> {
    const body = (await readObject(request)) as Partial<DhcpHostInput> | null
    if (!body) return problem(400, 'Expected a JSON object')
    const old = id === null ? null : (hosts.find((h) => hostId(h) === id) ?? null)
    if (id !== null && !old) return problem(404, 'No such device')
    const errors: Errors = []
    const mac = isText(body.mac) ? macKey(body.mac) : ''
    const others = hosts.filter((h) => h !== old)
    if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac)) {
      errors.push(['/mac', `"${body.mac ?? ''}" is not a MAC address such as "aa:bb:cc:dd:ee:ff".`])
    } else if (others.some((h) => h.mac === mac)) errors.push(['/mac', `${mac} is listed twice.`])
    const name = isText(body.name) && body.name.trim() ? body.name.trim().toLowerCase() : null
    if (name && !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) {
      errors.push(['/name', `"${name}" is not a name: use letters a to z, digits and hyphens.`])
    }
    const ip = isText(body.ip) && body.ip.trim() ? body.ip.trim() : null
    if (ip) {
      const scope = scopes.find((s) => inNetwork(ip, s.subnet))
      const holder = others.find((h) => h.ip === ip)
      if (!parseIpv4(ip)) errors.push(['/ip', 'Enter an IPv4 address such as 192.168.1.100.'])
      else if (holder)
        errors.push(['/ip', `This is already the address of ${holder.name ?? holder.mac}.`])
      else if (!scope) errors.push(['/ip', `${ip} is not in the subnet of any network.`])
      else if (scope.router === ip) errors.push(['/ip', `${ip} is the router’s address.`])
    }
    if (!name && !ip) errors.push(['/name', 'Give a name, a fixed address or both.'])
    if (errors.length) return invalid(errors)
    const host: Host = { mac, name, ip }
    hosts = old ? hosts.map((h) => (h === old ? host : h)) : [...hosts, host]
    if (ip) forgotten.delete(ip)
    return json({ id: hostId(host), ...host }, old ? 200 : 201)
  }

  function forgetLease(ip: string): Response {
    const known = enabled && scopes.some((s) => leasesOf(s).some((l) => l.ip === ip))
    if (!known) return problem(404, 'No such lease')
    forgotten.add(ip)
    return noContent()
  }

  return {
    isEnabled: () => enabled,
    async route(method: string, path: string, request: Request, admin: boolean) {
      if (!path.startsWith('/dhcp')) return null
      if (method !== 'GET' && !admin) return problem(403, 'Read-only role')
      const [, , part, key] = path.split('/').map(decodeURIComponent)
      if (path === '/dhcp') {
        if (method === 'GET') return json(view())
        if (method === 'PATCH') return update(request)
      }
      if (path === '/dhcp/check' && method === 'POST') {
        if (!enabled) return problem(409, 'DHCP is off')
        // The owner has turned the router's DHCP off by now.
        if (now() - checkFrom >= START_MS + CHECK_MS) routerServes = false
        checkFrom = now() - START_MS
        return new Response(null, { status: 202 })
      }
      if (part === 'scopes') {
        if (key === undefined && method === 'POST') return saveScope(request, null)
        if (key !== undefined && method === 'PATCH') return saveScope(request, key)
        if (key !== undefined && method === 'DELETE') return removeScope(key)
      }
      if (part === 'hosts') {
        if (key === undefined && method === 'GET') {
          return json({ items: hosts.map((h) => ({ id: hostId(h), ...h })) })
        }
        if (key === undefined && method === 'POST') return saveHost(request, null)
        if (key !== undefined && method === 'PATCH') return saveHost(request, key)
        if (key !== undefined && method === 'DELETE') {
          const before = hosts.length
          hosts = hosts.filter((h) => hostId(h) !== key)
          return hosts.length < before ? noContent() : problem(404, 'No such device')
        }
      }
      if (part === 'leases') {
        if (key === undefined && method === 'GET') {
          return json({ items: enabled ? scopes.flatMap(leasesOf) : [] })
        }
        if (key !== undefined && method === 'DELETE') return forgetLease(key)
      }
      return null
    },
  }
}
