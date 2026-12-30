// SPDX-License-Identifier: AGPL-3.0-or-later
// Helpers for the DHCP page: lists typed into one field, and the first network
// suggested from the device's own address.
import type { DhcpScope, Network } from '../api/types.ts'
import { networkOf, suggestedRange, withoutPrefix } from './net.ts'

/** "a, b c" -> ["a", "b", "c"] */
export const splitList = (text: string): string[] =>
  text
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean)

export const joinList = (items: readonly string[]): string => items.join(', ')

/** aa:bb:cc:dd:ee:ff, also with hyphens or in capitals. */
export const isMac = (text: string): boolean =>
  /^[0-9a-f]{2}([:-][0-9a-f]{2}){5}$/i.test(text.trim())

/** A name for the local domain made from the name a device sends. */
export const localName = (sent: string | null): string | null => {
  const name = (sent ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
  return name || null
}

export interface ScopeSuggestion {
  name: string
  interface: string
  subnet: string
  rangeStart: string
  rangeEnd: string
  router: string
}

/**
 * A first network for the interface the device is connected with: its subnet, a
 * range beside the device's own address and its router. Interfaces that already
 * have a network are skipped.
 */
export function suggestScope(
  network: Network | undefined,
  taken: readonly DhcpScope[],
): ScopeSuggestion {
  const used = new Set(taken.map((s) => s.interface))
  const names = new Set(taken.map((s) => s.name))
  let name = 'lan'
  for (let n = 2; names.has(name); n++) name = `lan${String(n)}`
  const empty = {
    name,
    interface: used.has('ethernet') ? 'wifi' : 'ethernet',
    subnet: '',
    rangeStart: '',
    rangeEnd: '',
    router: '',
  }
  if (!network) return empty
  const links = [
    ['ethernet', network.ethernet.status] as const,
    ['wifi', network.wifi.enabled ? network.wifi.status : null] as const,
  ]
  for (const [iface, status] of links) {
    const own = status?.connected ? status.addresses[0] : undefined
    if (!own || used.has(iface)) continue
    const range = suggestedRange(own)
    return {
      name,
      interface: iface,
      subnet: networkOf(own) ?? '',
      rangeStart: range?.start ?? '',
      rangeEnd: range?.end ?? '',
      router: status?.gateway && status.gateway !== withoutPrefix(own) ? status.gateway : '',
    }
  }
  return empty
}

/** True when the device has a fixed address on a port it uses. */
export function hasFixedAddress(n: Network): boolean {
  return n.ethernet.mode === 'static' || (n.wifi.enabled && n.wifi.mode === 'static')
}
