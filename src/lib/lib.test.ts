// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import type { DnsSettings, Network, Upstreams } from '../api/types.ts'
import { niceMax } from './chart.ts'
import { isMac, localName, splitList, suggestScope } from './dhcp.ts'
import {
  dnsChange,
  dnsForm,
  dnsProblems,
  durationSeconds,
  toDuration,
  wholeNumber,
} from './dnsSettings.ts'
import { en } from '../i18n/en.ts'
import {
  inNetwork,
  ipv4Number,
  isDomain,
  isIpv6,
  isNetwork,
  isReservedName,
  networkOf,
  suggestedRange,
} from './net.ts'
import { choiceFor, parseServer } from './upstream.ts'
import { safeRedirect } from './redirect.ts'
import { parseQueryLogSearch } from './search.ts'

describe('safeRedirect', () => {
  it.each(['/', '/queries', '/queries?status=blocked', '/lists#top'])('keeps %s', (path) => {
    expect(safeRedirect(path)).toBe(path)
  })

  it.each([
    'https://evil.example',
    '//evil.example/path',
    '/\\evil.example',
    'javascript:alert(1)',
    'queries',
    '/login',
    '/login?redirect=/',
    '/ok\nSet-Cookie: x',
    42,
    undefined,
  ])('rejects %j', (value) => {
    expect(safeRedirect(value)).toBeUndefined()
  })
})

describe('parseQueryLogSearch', () => {
  it('keeps valid filters and normalises case', () => {
    expect(
      parseQueryLogSearch({
        domain: ' Ads.Example ',
        client: '192.168.1.20',
        status: 'blocked',
        qtype: 'aaaa',
      }),
    ).toEqual({ domain: 'ads.example', client: '192.168.1.20', status: 'blocked', qtype: 'AAAA' })
  })

  it('drops unknown or malformed values', () => {
    expect(
      parseQueryLogSearch({
        domain: '',
        client: { x: 1 },
        status: 'everything',
        qtype: 'DROP TABLE',
      }),
    ).toEqual({ domain: undefined, client: undefined, status: undefined, qtype: undefined })
  })

  it('caps very long input', () => {
    const result = parseQueryLogSearch({ domain: 'a'.repeat(1000) })
    expect(result.domain).toHaveLength(255)
  })
})

describe('niceMax', () => {
  it.each([
    [0, 10],
    [7, 10],
    [180, 200],
    [2100, 2500],
    [3300, 5000],
    [10_000, 10_000],
  ])('%i → %i', (value, expected) => {
    expect(niceMax(value)).toBe(expected)
  })
})

describe('DHCP address helpers', () => {
  it('finds the network of an address', () => {
    expect(networkOf('192.168.1.2/24')).toBe('192.168.1.0/24')
    expect(networkOf('10.0.5.9/16')).toBe('10.0.0.0/16')
    expect(networkOf('nope')).toBeNull()
  })
  it('suggests a range beside the device', () => {
    expect(suggestedRange('192.168.1.2/24')).toEqual({
      start: '192.168.1.100',
      end: '192.168.1.199',
    })
    expect(suggestedRange('10.0.5.9/16')).toEqual({ start: '10.0.5.100', end: '10.0.5.199' })
    expect(suggestedRange('192.168.1.2/26')).toEqual({ start: '192.168.1.32', end: '192.168.1.62' })
    expect(suggestedRange('192.168.1.2/31')).toBeNull()
  })
  it('compares addresses as numbers', () => {
    expect(ipv4Number('0.0.1.2')).toBe(258)
    expect(inNetwork('192.168.1.50', '192.168.1.0/24')).toBe(true)
    expect(inNetwork('192.168.2.50', '192.168.1.0/24')).toBe(false)
  })
})

describe('DHCP page helpers', () => {
  it('splits lists typed into one field', () => {
    expect(splitList(' 1.1.1.1, 9.9.9.9  8.8.8.8,')).toEqual(['1.1.1.1', '9.9.9.9', '8.8.8.8'])
    expect(splitList('')).toEqual([])
  })
  it('knows a MAC address and makes local names', () => {
    expect(isMac('AA-BB-cc:dd:ee:ff')).toBe(true)
    expect(isMac('aa:bb:cc:dd:ee')).toBe(false)
    expect(localName('Annas iPhone!')).toBe('annasiphone')
    expect(localName('---')).toBeNull()
  })
  it('suggests the network of a free interface', () => {
    const link = (address: string | null) => ({
      device: 'eth0',
      mac: null,
      connected: address !== null,
      addresses: address ? [address] : [],
      ipv6Addresses: [],
      gateway: address ? '10.0.0.1' : null,
    })
    const network = {
      ethernet: {
        mode: 'dhcp',
        address: null,
        gateway: null,
        ipv6Slaac: true,
        status: link('10.0.0.7/24'),
      },
      wifi: {
        enabled: true,
        country: 'FI',
        ssid: 'x',
        hidden: false,
        security: 'wpa2',
        mode: 'dhcp',
        address: null,
        gateway: null,
        ipv6Slaac: true,
        status: link(null),
      },
      pending: null,
    } satisfies Network
    expect(suggestScope(network, [])).toEqual({
      name: 'lan',
      interface: 'ethernet',
      subnet: '10.0.0.0/24',
      rangeStart: '10.0.0.100',
      rangeEnd: '10.0.0.199',
      router: '10.0.0.1',
    })
    // Without data, a name and the free interface are all it can give.
    expect(suggestScope(undefined, [])).toMatchObject({
      name: 'lan',
      interface: 'ethernet',
      subnet: '',
    })
  })
})

describe('upstream servers', () => {
  it('reads the forms the device stores', () => {
    expect(parseServer('9.9.9.9')).toEqual({
      protocol: 'udp',
      ip: '9.9.9.9',
      port: 53,
      tlsName: null,
      path: null,
    })
    expect(parseServer('9.9.9.9:5353')).toMatchObject({ port: 5353 })
    expect(parseServer('tls://1.1.1.1#cloudflare-dns.com')).toMatchObject({
      protocol: 'tls',
      port: 853,
      tlsName: 'cloudflare-dns.com',
    })
    expect(parseServer('https://9.9.9.9/dns-query#dns.quad9.net')).toMatchObject({
      protocol: 'https',
      port: 443,
      path: '/dns-query',
    })
    expect(parseServer('https://9.9.9.9:8443#dns.quad9.net')).toMatchObject({
      port: 8443,
      path: '/dns-query',
    })
    expect(parseServer('tls://[2620:fe::fe]#dns.quad9.net')).toMatchObject({ ip: '2620:fe::fe' })
    expect(parseServer('[2620:fe::fe]:53')).toMatchObject({ ip: '2620:fe::fe', port: 53 })
  })

  it.each([
    ['dns.google', 'name'],
    ['tls://dns.quad9.net#dns.quad9.net', 'name'],
    ['tls://9.9.9.9', 'tlsName'],
    ['https://9.9.9.9/dns-query', 'tlsName'],
    ['9.9.9', 'format'],
    ['9.9.9.9:70000', 'format'],
    ['', 'format'],
  ])('refuses %s', (text, problem) => {
    expect(parseServer(text)).toBe(problem)
  })

  it('finds the preset in use, the default first', () => {
    const quad9 = ['tls://9.9.9.9#dns.quad9.net']
    const base = {
      selection: 'fastest',
      timeoutMs: 1800,
      presets: [
        { id: 'quad9', name: 'Quad9', blocks: 'malware', servers: quad9 },
        { id: 'default', name: 'Default', blocks: 'malware', servers: quad9 },
      ],
    } as const
    const using = (servers: string[], isDefault: boolean) =>
      ({
        ...base,
        presets: [...base.presets],
        isDefault,
        servers: servers.map((server) => ({ server })),
      }) as unknown as Upstreams
    expect(choiceFor(using(quad9, true))).toBe('default')
    expect(choiceFor(using(quad9, false))).toBe('quad9')
    expect(choiceFor(using(['1.2.3.4'], false))).toBe('own')
  })
})

describe('DNS answer settings', () => {
  it.each(['::1', 'fd00::53', '2001:db8:0:0:0:0:0:1'])('takes %s as IPv6', (text) => {
    expect(isIpv6(text)).toBe(true)
  })
  it.each(['1.2.3.4', 'fd00:::1', '1::2::3', 'abcde::1', 'fd00'])('refuses %s as IPv6', (text) => {
    expect(isIpv6(text)).toBe(false)
  })
  it('knows networks and domains', () => {
    expect(isNetwork('192.168.0.0/16')).toBe(true)
    expect(isNetwork('fd00::/8')).toBe(true)
    expect(isNetwork('fd00::/129')).toBe(false)
    expect(isNetwork('192.168.0.1')).toBe(false)
    expect(isDomain('home.arpa')).toBe(true)
    expect(isDomain('-bad.example')).toBe(false)
    expect(wholeNumber(' 12 ')).toBe(12)
    expect(wholeNumber('1.5')).toBeNull()
  })

  const settings: DnsSettings = {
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
    cacheEntries: 10000,
    keepCache: 'auto',
    serveStaleMaxSeconds: 86400,
    cacheMinTtlSeconds: 0,
    cacheMaxTtlSeconds: 86400,
    cacheMaxNegativeTtlSeconds: 3600,
    cacheExclude: [],
    localDomain: 'home.arpa',
    allowClients: ['192.168.0.0/16'],
    allowLocalNetworks: true,
    trustedRouters: [],
  }

  it('checks one part and sends only that part', () => {
    const form = { ...dnsForm(settings), responseMode: 'ip' as const }
    expect(dnsProblems('blocked', form, en)).toHaveProperty('responseIps')
    // Two IPv4 addresses are one too many.
    expect(
      dnsProblems('blocked', { ...form, responseIps: '10.0.0.1, 10.0.0.2' }, en),
    ).toHaveProperty('responseIps')
    const ok = { ...form, responseIps: '10.0.0.1, fd00::1' }
    expect(dnsProblems('blocked', ok, en)).toEqual({})
    // Another part's mistakes don't stop this one.
    expect(dnsProblems('blocked', { ...ok, allowClients: '' }, en)).toEqual({})
    expect(dnsProblems('who', { ...ok, allowClients: '' }, en)).toHaveProperty('allowClients')
    expect(dnsChange('blocked', ok, settings)).toEqual({
      responseMode: 'ip',
      responseIps: ['10.0.0.1', 'fd00::1'],
      blockTtlSeconds: 2,
      cnameInspection: true,
    })
    expect(dnsChange('cache', { ...ok, cacheEntries: '0' }, settings)).toEqual({
      cacheEntries: 0,
      serveStale: true,
      prefetch: true,
      keepCache: 'auto',
      serveStaleMaxSeconds: 86400,
    })
  })

  it('refuses reserved local domains and sends who may ask', () => {
    const form = dnsForm(settings)
    for (const name of ['home.alt', 'localhost', 'x.onion.', 'INVALID']) {
      expect(isReservedName(name), name).toBe(true)
      expect(dnsProblems('who', { ...form, localDomain: name.replace(/\.$/, '') }, en)).toEqual({
        localDomain: 'Names under localhost, invalid, onion and alt can’t be used here.',
      })
    }
    expect(isReservedName('alternative.example')).toBe(false)
    expect(dnsChange('who', { ...form, allowLocalNetworks: false }, settings)).toEqual({
      localDomain: 'home.arpa',
      allowClients: ['192.168.0.0/16'],
      allowLocalNetworks: false,
      trustedRouters: [],
    })
  })

  it('edits times as a number and a unit', () => {
    expect(toDuration(86400)).toEqual({ amount: '1', unit: 'days' })
    expect(toDuration(5400)).toEqual({ amount: '90', unit: 'minutes' })
    expect(toDuration(90)).toEqual({ amount: '90', unit: 'seconds' })
    expect(toDuration(0)).toEqual({ amount: '0', unit: 'seconds' })
    expect(durationSeconds({ amount: '2', unit: 'hours' })).toBe(7200)
    expect(durationSeconds({ amount: '1.5', unit: 'hours' })).toBeNull()
  })

  it('checks the cache times and sends only what changed', () => {
    const form = dnsForm(settings)
    expect(dnsProblems('cacheKeep', form, en)).toEqual({})
    // Saving nothing new empties no cache.
    expect(dnsChange('cacheKeep', form, settings)).toEqual({})
    const hours = (amount: string) => ({ amount, unit: 'hours' as const })
    expect(dnsProblems('cacheKeep', { ...form, cacheMinTtlSeconds: hours('2') }, en)).toEqual({
      cacheMinTtlSeconds: 'Give 0 seconds to 1 hour.',
    })
    expect(
      dnsProblems(
        'cacheKeep',
        {
          ...form,
          cacheMinTtlSeconds: hours('1'),
          cacheMaxTtlSeconds: { amount: '30', unit: 'minutes' },
        },
        en,
      ),
    ).toEqual({ cacheMinTtlSeconds: 'This can’t be longer than “Keep answers at most”.' })
    expect(dnsProblems('cacheKeep', { ...form, cacheExclude: 'ok.example, -bad' }, en)).toEqual({
      cacheExclude: 'Give domains such as example.com, separated by commas.',
    })
    expect(
      dnsChange(
        'cacheKeep',
        { ...form, cacheMaxTtlSeconds: hours('12'), cacheExclude: 'Bank.Example., bank.example' },
        settings,
      ),
    ).toEqual({ cacheMaxTtlSeconds: 43200, cacheExclude: ['bank.example'] })
    // The longest time for old answers matters only while they are used.
    const off = { ...form, serveStale: false, serveStaleMaxSeconds: hours('x') }
    expect(dnsProblems('cache', off, en)).toEqual({})
    expect(dnsChange('cache', off, settings)).not.toHaveProperty('serveStaleMaxSeconds')
  })
})
