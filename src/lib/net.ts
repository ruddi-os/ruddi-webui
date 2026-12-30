// SPDX-License-Identifier: AGPL-3.0-or-later
// IPv4 addresses as the network settings take them, such as 192.168.1.2/24.

/** The four parts of an IPv4 address, or null. */
export function parseIpv4(text: string): number[] | null {
  const parts = text.split('.')
  if (parts.length !== 4) return null
  const octets = parts.map((p) => (/^(?:0|[1-9]\d{0,2})$/.test(p) ? Number(p) : NaN))
  return octets.every((o) => o <= 255) ? octets : null
}

const toNumber = (o: number[]) => o.reduce((n, part) => n * 256 + part, 0)

/** An address with its prefix, such as 192.168.1.2/24. */
export function parseCidr(text: string): { address: number[]; prefix: number } | null {
  const match = /^([\d.]+)\/(\d{1,2})$/.exec(text.trim())
  if (!match?.[1] || !match[2]) return null
  const address = parseIpv4(match[1])
  const prefix = Number(match[2])
  return address && prefix >= 1 && prefix <= 32 ? { address, prefix } : null
}

/** Whether the gateway sits in the same network as the address. */
export function sameNetwork(cidr: string, gateway: string): boolean {
  const net = parseCidr(cidr)
  const gw = parseIpv4(gateway.trim())
  if (!net || !gw) return false
  const size = 2 ** (32 - net.prefix)
  return Math.floor(toNumber(net.address) / size) === Math.floor(toNumber(gw) / size)
}

/** The address without its prefix. */
export const withoutPrefix = (cidr: string) => cidr.split('/')[0] ?? cidr

/** Whether the browser opened the device by its address rather than by a name. */
export function isAddress(hostname: string): boolean {
  return parseIpv4(hostname) !== null || hostname.startsWith('[')
}

/** The web interface at another address, on the port this page uses. */
export function siteAt(address: string, page: { protocol: string; port: string }): string {
  const port = page.port ? `:${page.port}` : ''
  return `${page.protocol}//${address}${port}/`
}

/** 95 -> "1:35" */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`
}

const toText = (n: number) =>
  [24, 16, 8, 0].map((shift) => String(Math.floor(n / 2 ** shift) % 256)).join('.')

/** The address as a number, for comparing and counting. */
export function ipv4Number(text: string): number | null {
  const octets = parseIpv4(text.trim())
  return octets ? toNumber(octets) : null
}

/** The network an address belongs to: 192.168.1.2/24 -> 192.168.1.0/24. */
export function networkOf(cidr: string): string | null {
  const net = parseCidr(cidr)
  if (!net) return null
  const size = 2 ** (32 - net.prefix)
  return `${toText(Math.floor(toNumber(net.address) / size) * size)}/${String(net.prefix)}`
}

/** Whether the address is in the network, such as 192.168.1.0/24. */
export const inNetwork = (address: string, network: string) => sameNetwork(network, address)

/**
 * Addresses a DHCP server could give out in the network of the device's address:
 * .100 to .199 in a /24, else the upper half, without the network and broadcast
 * addresses.
 */
export function suggestedRange(cidr: string): { start: string; end: string } | null {
  const net = parseCidr(cidr)
  if (!net || net.prefix > 30) return null
  const size = 2 ** (32 - net.prefix)
  const first = Math.floor(toNumber(net.address) / size) * size
  if (size >= 256) {
    const block = first + Math.floor((toNumber(net.address) - first) / 256) * 256
    return { start: toText(block + 100), end: toText(block + 199) }
  }
  return { start: toText(first + size / 2), end: toText(first + size - 2) }
}

/** A loose IPv6 check: hex groups and colons, with at most one "::". */
export function isIpv6(text: string): boolean {
  if (!/^[0-9a-f:]+$/i.test(text) || !text.includes(':') || text.includes(':::')) return false
  if (/^:[^:]|[^:]:$/.test(text)) return false
  const doubles = text.split('::').length - 1
  if (doubles > 1) return false
  const groups = text.split(':').filter(Boolean)
  return groups.every((g) => g.length <= 4) && (doubles ? groups.length < 8 : groups.length === 8)
}

export const isIpAddress = (text: string) => parseIpv4(text) !== null || isIpv6(text)

/** 192.168.0.0/16 or fd00::/8 */
export function isNetwork(text: string): boolean {
  if (parseCidr(text)) return true
  const [address = '', prefix = '', ...rest] = text.split('/')
  return rest.length === 0 && isIpv6(address) && /^\d{1,3}$/.test(prefix) && Number(prefix) <= 128
}

/** Names that never go to DNS servers: under localhost, invalid, onion or alt. */
export const isReservedName = (text: string) =>
  /(^|\.)(localhost|invalid|onion|alt)\.?$/i.test(text.trim())

/** home.arpa, example.com: letters, digits and hyphens between dots. */
export const isDomain = (text: string) =>
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(
    text,
  )
