// SPDX-License-Identifier: AGPL-3.0-or-later
// Network settings in the mock. A change is used two seconds after it is saved and
// is undone after two minutes unless it is confirmed over an address it keeps.
// The browser stays at the address the device had at the start.
import type {
  Diagnostic,
  Ethernet,
  EthernetInput,
  LinkStatus,
  Network,
  Wifi,
  WifiInput,
} from '../api/types.ts'
import { parseCidr, parseIpv4, sameNetwork, withoutPrefix } from '../lib/net.ts'
import { invalid, json, noContent, problem, readObject } from './http.ts'

const CONFIRM_SECONDS = 120
const IN_USE_AFTER_MS = 2000
/** Wi-Fi takes a while to join a network. */
const JOIN_MS = 8000
const ROUTER = '192.168.1.1'
/** What the router's DHCP gives the device. */
const FROM_ROUTER = { wired: '192.168.1.2/24', wifi: '192.168.1.37/24' }
const SECURITY = ['open', 'wpa2', 'wpa2-wpa3', 'wpa3'] as const

type Errors = [string, string][]

export interface Settings {
  ethernet: Omit<Ethernet, 'status'>
  wifi: Omit<Wifi, 'status'>
  /** Stored passphrase and the network it was given for. */
  passphrase: { ssid: string; value: string } | null
}

/** Refuses a change that would break something else, such as the DHCP server. */
type Guard = (before: Settings, after: Settings) => Response | null

/** `fixed`: the device starts with a fixed address instead of one from the router. */
export function createNetwork(now: () => number, hasWiredPort: boolean, fixed = false) {
  let settings: Settings = {
    ethernet:
      fixed && hasWiredPort
        ? { mode: 'static', address: FROM_ROUTER.wired, gateway: ROUTER, ipv6Slaac: true }
        : { mode: 'dhcp', address: null, gateway: null, ipv6Slaac: true },
    wifi: hasWiredPort
      ? {
          enabled: false,
          country: null,
          ssid: null,
          hidden: false,
          security: 'wpa2-wpa3',
          mode: 'dhcp',
          address: null,
          gateway: null,
          ipv6Slaac: true,
        }
      : {
          enabled: true,
          country: 'FI',
          ssid: 'Koti',
          hidden: false,
          security: 'wpa2',
          mode: fixed ? 'static' : 'dhcp',
          address: fixed ? FROM_ROUTER.wifi : null,
          gateway: fixed ? ROUTER : null,
          ipv6Slaac: true,
        },
    passphrase: hasWiredPort ? null : { ssid: 'Koti', value: 'demo-passphrase' },
  }
  let pending: { appliedAt: number; before: Settings } | null = null
  let revertedAt: number | null = null
  /** When the Wi-Fi settings in force were first used. */
  let wifiFrom = -Infinity
  let guard: Guard = () => null
  const browserAt = withoutPrefix(hasWiredPort ? FROM_ROUTER.wired : FROM_ROUTER.wifi)

  function wired(s: Settings): LinkStatus | null {
    if (!hasWiredPort) return null
    const address = s.ethernet.mode === 'static' ? s.ethernet.address : FROM_ROUTER.wired
    return {
      device: 'eth0',
      mac: 'dc:a6:32:4e:7a:01',
      connected: true,
      addresses: address ? [address] : [],
      ipv6Addresses: s.ethernet.ipv6Slaac ? ['fd00::53', '2001:db8:1234::53'] : [],
      gateway: s.ethernet.mode === 'static' ? s.ethernet.gateway : ROUTER,
    }
  }

  function wireless(s: Settings): LinkStatus {
    const joined = s !== settings || now() >= wifiFrom + JOIN_MS
    const on = s.wifi.enabled && s.wifi.ssid !== null && joined
    const address = s.wifi.mode === 'static' ? s.wifi.address : FROM_ROUTER.wifi
    return {
      device: 'wlan0',
      mac: 'dc:a6:32:4e:7a:02',
      connected: on,
      addresses: on && address ? [address] : [],
      ipv6Addresses: on && s.wifi.ipv6Slaac ? ['fd00::37'] : [],
      gateway: on ? (s.wifi.mode === 'static' ? s.wifi.gateway : ROUTER) : null,
    }
  }

  /** Settings that are in use now: the old ones until the new ones start. */
  const inUse = () =>
    pending && now() - pending.appliedAt < IN_USE_AFTER_MS ? pending.before : settings

  function current(): Network {
    if (pending && now() - pending.appliedAt >= CONFIRM_SECONDS * 1000) {
      revertedAt = pending.appliedAt + CONFIRM_SECONDS * 1000
      if (JSON.stringify(settings.wifi) !== JSON.stringify(pending.before.wifi)) {
        wifiFrom = revertedAt
      }
      settings = pending.before
      pending = null
    }
    const used = inUse()
    return {
      ethernet: { ...settings.ethernet, status: wired(used) },
      wifi: { ...settings.wifi, status: wireless(used) },
      pending: pending
        ? {
            remainingSeconds: Math.max(
              0,
              CONFIRM_SECONDS - Math.floor((now() - pending.appliedAt) / 1000),
            ),
          }
        : null,
    }
  }

  function addressErrors(mode: unknown, address: unknown, gateway: unknown, errors: Errors) {
    if (mode !== 'dhcp' && mode !== 'static') errors.push(['/mode', 'Use dhcp or static.'])
    if (mode !== 'static') return
    if (typeof address !== 'string' || !parseCidr(address)) {
      errors.push(['/address', 'Give the address with its prefix, such as 192.168.1.2/24.'])
    }
    if (typeof gateway !== 'string' || !parseIpv4(gateway)) {
      errors.push(['/gateway', 'Give the router’s address, such as 192.168.1.1.'])
    } else if (
      typeof address === 'string' &&
      parseCidr(address) &&
      !sameNetwork(address, gateway)
    ) {
      errors.push(['/gateway', 'The router must be in the same network as the address.'])
    }
  }

  function apply(next: Settings): Response {
    const refused = guard(settings, next)
    if (refused) return refused
    if (JSON.stringify(next.wifi) !== JSON.stringify(settings.wifi)) {
      wifiFrom = now() + IN_USE_AFTER_MS
    }
    pending = { appliedAt: now(), before: settings }
    settings = next
    revertedAt = null
    return json(current())
  }

  async function changeEthernet(request: Request): Promise<Response> {
    const body = (await readObject(request)) as Partial<EthernetInput> | null
    if (!body) return problem(400, 'Expected a JSON object')
    const errors: Errors = []
    addressErrors(body.mode, body.address, body.gateway, errors)
    if (errors.length) return invalid(errors)
    const fixed = body.mode === 'static'
    return apply({
      ...settings,
      ethernet: {
        mode: fixed ? 'static' : 'dhcp',
        address: fixed ? (body.address ?? null) : null,
        gateway: fixed ? (body.gateway ?? null) : null,
        ipv6Slaac: body.ipv6Slaac ?? true,
      },
    })
  }

  async function changeWifi(request: Request): Promise<Response> {
    const body = (await readObject(request)) as Partial<WifiInput> | null
    if (!body) return problem(400, 'Expected a JSON object')
    const errors: Errors = []
    const enabled = body.enabled === true
    const ssid = typeof body.ssid === 'string' ? body.ssid : null
    const security = SECURITY.find((s) => s === body.security)
    if (!security) errors.push(['/security', 'Use open, wpa2, wpa2-wpa3 or wpa3.'])
    let passphrase = settings.passphrase
    if (enabled) {
      if (!ssid || ssid.length > 32) errors.push(['/ssid', 'Give the name of the network.'])
      if (typeof body.country !== 'string' || !/^[A-Z]{2}$/.test(body.country)) {
        errors.push(['/country', 'Give the country as two capital letters, such as FI.'])
      }
      if (security && security !== 'open' && ssid) {
        if (typeof body.passphrase === 'string') {
          if (body.passphrase.length < 8 || body.passphrase.length > 63) {
            errors.push(['/passphrase', 'The passphrase has 8 to 63 characters.'])
          }
          passphrase = { ssid, value: body.passphrase }
        } else if (passphrase?.ssid !== ssid) {
          errors.push(['/passphrase', 'Give the passphrase for this network.'])
        }
      }
      addressErrors(body.mode, body.address, body.gateway, errors)
    }
    if (errors.length) return invalid(errors)
    const fixed = enabled && body.mode === 'static'
    return apply({
      ...settings,
      passphrase,
      wifi: {
        enabled,
        country: typeof body.country === 'string' ? body.country : null,
        ssid,
        hidden: body.hidden === true,
        security: security ?? 'wpa2-wpa3',
        mode: fixed ? 'static' : 'dhcp',
        address: fixed ? (body.address ?? null) : null,
        gateway: fixed ? (body.gateway ?? null) : null,
        ipv6Slaac: body.ipv6Slaac ?? true,
      },
    })
  }

  function confirm(): Response {
    current()
    if (!pending) return problem(409, 'No network change is waiting')
    if (now() - pending.appliedAt < IN_USE_AFTER_MS) {
      return problem(409, 'The new network settings are not in use yet', { 'Retry-After': '2' })
    }
    // Addresses the new settings give, whether Wi-Fi has joined yet or not.
    const { ethernet: e, wifi: w } = settings
    const given = [
      hasWiredPort ? (e.mode === 'static' ? e.address : FROM_ROUTER.wired) : null,
      w.enabled ? (w.mode === 'static' ? w.address : FROM_ROUTER.wifi) : null,
    ]
    const kept = given.some((a) => a !== null && withoutPrefix(a) === browserAt)
    if (!kept) return problem(409, 'This connection goes to the device’s old address')
    pending = null
    return noContent()
  }

  return {
    /** The stored settings: during a trial, the ones being tried. */
    stored: (): Settings => (current(), settings),
    isPending: () => (current(), pending !== null),
    /** Addresses in use on an interface now, with their prefix. */
    addressesOn(name: 'ethernet' | 'wifi'): string[] {
      const n = current()
      return (name === 'ethernet' ? n.ethernet.status : n.wifi.status)?.addresses ?? []
    },
    setGuard(next: Guard) {
      guard = next
    },
    async route(method: string, path: string, request: Request, admin: boolean) {
      if (!path.startsWith('/network')) return null
      const write = method !== 'GET'
      if (write && !admin) return problem(403, 'Read-only role')
      if (method === 'GET' && path === '/network') return json(current())
      if (method === 'POST' && path === '/network/confirm') return confirm()
      if (method === 'PATCH' && (path === '/network/ethernet' || path === '/network/wifi')) {
        current()
        if (pending) return problem(409, 'The new network settings are not confirmed yet')
        return path === '/network/ethernet' ? changeEthernet(request) : changeWifi(request)
      }
      return null
    },
    /** The device tells when it went back to the settings from before. */
    diagnostics(): Diagnostic[] {
      current()
      if (revertedAt === null) return []
      return [
        {
          id: 'diag-network',
          code: 'network_reverted',
          severity: 'warning',
          message:
            'Nobody confirmed the new network settings in time, so the ones from before are back.',
          since: new Date(revertedAt).toISOString(),
        },
      ]
    },
  }
}
