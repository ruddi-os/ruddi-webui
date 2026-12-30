// SPDX-License-Identifier: AGPL-3.0-or-later
// Reading network settings on trial: what changed, and where the device goes.
import type { Network } from '../api/types.ts'
import { withoutPrefix } from './net.ts'

/** The settings without what the interfaces have now. */
export const settingsOf = (n: Network) =>
  JSON.stringify([
    { ...n.ethernet, status: null },
    { ...n.wifi, status: null },
  ])

type Iface = Network['ethernet'] | Network['wifi']
const ifaces = (n: Network): Iface[] => [n.ethernet, n.wifi]
const inUse = (i: Iface) => i.status !== null && (!('enabled' in i) || i.enabled)
const fixedOf = (i: Iface) =>
  inUse(i) && i.mode === 'static' && i.address ? withoutPrefix(i.address) : null

/** Fixed addresses in the new settings, other than the one this page uses. */
export function newAddresses(n: Network, host: string): string[] {
  return ifaces(n)
    .map(fixedOf)
    .filter((a): a is string => a !== null && a !== host)
}

/**
 * Whether a change takes this page's address away, from the settings before and
 * after: "link" when a new fixed address is known, "router" when the router gives it.
 */
export function leaving(before: Network, after: Network, host: string): 'link' | 'router' | null {
  const was = ifaces(before)
  const now = ifaces(after)
  const toRouter = was.some((w, i) => w.mode === 'static' && now[i]?.mode === 'dhcp')
  const known = (w: Iface) => [
    ...(w.status?.addresses.map(withoutPrefix) ?? []),
    ...(w.address ? [withoutPrefix(w.address)] : []),
  ]
  const at = was.findIndex((w) => known(w).includes(host))
  // Opened by a name, or at an address the settings don't show.
  if (at < 0) return toRouter ? 'router' : null
  const w = was[at]
  const a = now[at]
  if (!w || !a || fixedOf(a) === host) return null
  // From the router before and after: the router keeps giving the same address.
  if (w.mode === 'dhcp' && a.mode === 'dhcp' && inUse(a)) return null
  return newAddresses(after, host).length ? 'link' : 'router'
}
