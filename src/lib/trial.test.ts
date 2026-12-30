// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { networkPollMs } from '../api/queries.ts'
import type { Network } from '../api/types.ts'
import { leaving, newAddresses } from './trial.ts'

const link = (addresses: string[], connected = true) => ({
  device: 'eth0',
  mac: null,
  connected,
  addresses,
  ipv6Addresses: [],
  gateway: '192.168.1.1',
})

function network(
  ethernet: Partial<Network['ethernet']> = {},
  wifi: Partial<Network['wifi']> = {},
): Network {
  return {
    ethernet: {
      mode: 'dhcp',
      address: null,
      gateway: null,
      ipv6Slaac: true,
      status: link(['192.168.1.2/24']),
      ...ethernet,
    },
    wifi: {
      enabled: false,
      country: null,
      ssid: null,
      hidden: false,
      security: 'wpa2',
      mode: 'dhcp',
      address: null,
      gateway: null,
      ipv6Slaac: true,
      status: link([], false),
      ...wifi,
    },
    pending: null,
  }
}

const fixed = (address: string) => ({ mode: 'static' as const, address, gateway: '192.168.1.1' })

describe('leaving', () => {
  it('stays when this page’s address stays', () => {
    expect(leaving(network(), network(fixed('192.168.1.2/24')), '192.168.1.2')).toBeNull()
    expect(leaving(network(), network({ ipv6Slaac: false }), '192.168.1.2')).toBeNull()
  })

  it('links to a new fixed address', () => {
    const after = network(fixed('192.168.1.50/24'))
    expect(leaving(network(), after, '192.168.1.2')).toBe('link')
    expect(newAddresses(after, '192.168.1.2')).toEqual(['192.168.1.50'])
  })

  it('points to the router when it gives the address', () => {
    const before = network(fixed('192.168.1.2/24'))
    expect(leaving(before, network(), '192.168.1.2')).toBe('router')
    // Opened by a name: the address may still change.
    expect(leaving(before, network(), 'ruddi.lan')).toBe('router')
    expect(leaving(network(), network(fixed('192.168.1.50/24')), 'ruddi.lan')).toBeNull()
  })
})

describe('networkPollMs', () => {
  it('follows a trial and the minute after it', () => {
    expect(networkPollMs({ ...network(), pending: { remainingSeconds: 90 } }, 0)).toBe(3000)
    expect(networkPollMs(network(), 30_000)).toBe(3000)
    expect(networkPollMs(network(), 90_000)).toBe(false)
  })

  it('follows Wi-Fi while it joins', () => {
    const joining = network({}, { enabled: true, ssid: 'Koti' })
    expect(networkPollMs(joining, 90_000)).toBe(5000)
    const joined = network({}, { enabled: true, ssid: 'Koti', status: link(['192.168.1.37/24']) })
    expect(networkPollMs(joined, 90_000)).toBe(false)
  })
})
