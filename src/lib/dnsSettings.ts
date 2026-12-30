// SPDX-License-Identifier: AGPL-3.0-or-later
// The DNS answer settings as the page edits them: one form, shown in parts, and
// each part sends only its own fields.
import type { DnsSettings, DnsSettingsChange, KeepCache, ResponseMode } from '../api/types.ts'
import type { Messages } from '../i18n/types.ts'
import { joinList, splitList } from './dhcp.ts'
import { isDomain, isIpAddress, isNetwork, isReservedName, parseIpv4 } from './net.ts'

export type AnswersPart = 'blocked' | 'protection' | 'cache' | 'cacheKeep' | 'who'

export type TimeUnit = 'seconds' | 'minutes' | 'hours' | 'days'
export const TIME_UNITS: readonly TimeUnit[] = ['seconds', 'minutes', 'hours', 'days']
const UNIT_SECONDS: Record<TimeUnit, number> = {
  seconds: 1,
  minutes: 60,
  hours: 3600,
  days: 86_400,
}

/** A time as the form edits it: a number and its unit. */
export interface Duration {
  amount: string
  unit: TimeUnit
}

/** 3600 -> 1 hour; 90 -> 90 seconds; 0 -> 0 seconds. */
export function toDuration(seconds: number): Duration {
  const unit =
    [...TIME_UNITS].reverse().find((u) => seconds > 0 && seconds % UNIT_SECONDS[u] === 0) ??
    'seconds'
  return { amount: String(seconds / UNIT_SECONDS[unit]), unit }
}

/** The duration in seconds, or null when the number isn't whole. */
export const durationSeconds = (d: Duration): number | null => {
  const amount = wholeNumber(d.amount)
  return amount === null ? null : amount * UNIT_SECONDS[d.unit]
}

/** The cache times that the device accepts, in seconds. */
export const CACHE_LIMITS = {
  cacheMinTtlSeconds: [0, 3600],
  cacheMaxTtlSeconds: [60, 604_800],
  cacheMaxNegativeTtlSeconds: [0, 86_400],
  serveStaleMaxSeconds: [60, 604_800],
} as const
export const MAX_CACHE_EXCLUDE = 256

type CacheTime = keyof typeof CACHE_LIMITS

/** A domain as the device keeps it: lower-case, without a trailing dot. */
const plainDomain = (d: string) => d.toLowerCase().replace(/\.$/, '')
const domainList = (text: string) => [...new Set(splitList(text).map(plainDomain))]

export interface DnsForm {
  responseMode: ResponseMode
  responseIps: string
  blockTtlSeconds: string
  cnameInspection: boolean
  rebindingProtection: boolean
  rebindingAllow: string
  dohCanary: boolean
  privateRelay: boolean
  resolverArpa: boolean
  rateLimitPerMinute: string
  cacheEntries: string
  serveStale: boolean
  prefetch: boolean
  keepCache: KeepCache
  serveStaleMaxSeconds: Duration
  cacheMinTtlSeconds: Duration
  cacheMaxTtlSeconds: Duration
  cacheMaxNegativeTtlSeconds: Duration
  cacheExclude: string
  localDomain: string
  allowClients: string
  allowLocalNetworks: boolean
  trustedRouters: string
}

export type DnsFormProblems = Partial<Record<keyof DnsForm, string>>

export const dnsForm = (s: DnsSettings): DnsForm => ({
  responseMode: s.responseMode,
  responseIps: joinList(s.responseIps),
  blockTtlSeconds: String(s.blockTtlSeconds),
  cnameInspection: s.cnameInspection,
  rebindingProtection: s.rebindingProtection,
  rebindingAllow: joinList(s.rebindingAllow),
  dohCanary: s.specialDomains.dohCanary,
  privateRelay: s.specialDomains.privateRelay,
  resolverArpa: s.specialDomains.resolverArpa,
  rateLimitPerMinute: String(s.rateLimitPerMinute),
  cacheEntries: String(s.cacheEntries),
  serveStale: s.serveStale,
  prefetch: s.prefetch,
  keepCache: s.keepCache,
  serveStaleMaxSeconds: toDuration(s.serveStaleMaxSeconds),
  cacheMinTtlSeconds: toDuration(s.cacheMinTtlSeconds),
  cacheMaxTtlSeconds: toDuration(s.cacheMaxTtlSeconds),
  cacheMaxNegativeTtlSeconds: toDuration(s.cacheMaxNegativeTtlSeconds),
  cacheExclude: joinList(s.cacheExclude),
  localDomain: s.localDomain,
  allowClients: joinList(s.allowClients),
  allowLocalNetworks: s.allowLocalNetworks,
  trustedRouters: joinList(s.trustedRouters),
})

/** "12" -> 12; anything but digits -> null. */
export const wholeNumber = (text: string): number | null =>
  /^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : null

/** What is wrong with one part of the form, by field. */
export function dnsProblems(part: AnswersPart, f: DnsForm, t: Messages): DnsFormProblems {
  const out: DnsFormProblems = {}
  const number = (field: 'blockTtlSeconds' | 'rateLimitPerMinute' | 'cacheEntries') => {
    if (wholeNumber(f[field]) === null) out[field] = t.dns.needNumber
  }
  const time = (field: CacheTime) => {
    const seconds = durationSeconds(f[field])
    const [low, high] = CACHE_LIMITS[field]
    if (seconds === null) out[field] = t.dns.needNumber
    else if (seconds < low || seconds > high) out[field] = t.dns.timeRanges[field]
  }
  if (part === 'blocked') {
    const ips = splitList(f.responseIps)
    const v4 = ips.filter((ip) => parseIpv4(ip)).length
    if (
      f.responseMode === 'ip' &&
      (!ips.length || !ips.every(isIpAddress) || v4 > 1 || ips.length - v4 > 1)
    ) {
      out.responseIps = t.dns.responseIpsHint
    }
    number('blockTtlSeconds')
  }
  if (part === 'protection') {
    if (!splitList(f.rebindingAllow).every(isDomain)) out.rebindingAllow = t.dns.needDomain
    number('rateLimitPerMinute')
  }
  if (part === 'cache') {
    number('cacheEntries')
    if (f.serveStale) time('serveStaleMaxSeconds')
  }
  if (part === 'cacheKeep') {
    time('cacheMinTtlSeconds')
    time('cacheMaxTtlSeconds')
    time('cacheMaxNegativeTtlSeconds')
    const least = durationSeconds(f.cacheMinTtlSeconds)
    const most = durationSeconds(f.cacheMaxTtlSeconds)
    if (!out.cacheMinTtlSeconds && least !== null && most !== null && least > most) {
      out.cacheMinTtlSeconds = t.dns.minOverMax
    }
    const domains = domainList(f.cacheExclude)
    if (!domains.every(isDomain)) out.cacheExclude = t.dns.needDomains
    else if (domains.length > MAX_CACHE_EXCLUDE) out.cacheExclude = t.dns.tooManyDomains
  }
  if (part === 'who') {
    if (!isDomain(f.localDomain.trim())) out.localDomain = t.dns.needDomain
    else if (isReservedName(f.localDomain)) out.localDomain = t.dns.reservedDomain
    const nets = splitList(f.allowClients)
    if (!nets.length || !nets.every(isNetwork)) out.allowClients = t.dns.needNetworks
    if (!splitList(f.trustedRouters).every(isIpAddress)) out.trustedRouters = t.dns.needAddresses
  }
  return out
}

/**
 * The change for one part. Call it only when dnsProblems found nothing. The cache
 * times and the names never kept are sent only when they changed, because saving
 * them empties the cache: an empty change means there is nothing to save.
 */
export function dnsChange(part: AnswersPart, f: DnsForm, before: DnsSettings): DnsSettingsChange {
  const n = (text: string) => wholeNumber(text) ?? 0
  const seconds = (d: Duration) => durationSeconds(d) ?? 0
  switch (part) {
    case 'blocked':
      return {
        responseMode: f.responseMode,
        ...(f.responseMode === 'ip' ? { responseIps: splitList(f.responseIps) } : {}),
        blockTtlSeconds: n(f.blockTtlSeconds),
        cnameInspection: f.cnameInspection,
      }
    case 'protection':
      return {
        rebindingProtection: f.rebindingProtection,
        rebindingAllow: splitList(f.rebindingAllow),
        specialDomains: {
          dohCanary: f.dohCanary,
          privateRelay: f.privateRelay,
          resolverArpa: f.resolverArpa,
        },
        rateLimitPerMinute: n(f.rateLimitPerMinute),
      }
    case 'cache':
      return {
        cacheEntries: n(f.cacheEntries),
        serveStale: f.serveStale,
        prefetch: f.prefetch,
        keepCache: f.keepCache,
        ...(f.serveStale ? { serveStaleMaxSeconds: seconds(f.serveStaleMaxSeconds) } : {}),
      }
    case 'cacheKeep': {
      const change: DnsSettingsChange = {}
      for (const field of [
        'cacheMinTtlSeconds',
        'cacheMaxTtlSeconds',
        'cacheMaxNegativeTtlSeconds',
      ] as const) {
        const value = seconds(f[field])
        if (value !== before[field]) change[field] = value
      }
      const exclude = domainList(f.cacheExclude)
      if (exclude.join() !== before.cacheExclude.join()) change.cacheExclude = exclude
      return change
    }
    case 'who':
      return {
        localDomain: f.localDomain.trim(),
        allowClients: splitList(f.allowClients),
        allowLocalNetworks: f.allowLocalNetworks,
        trustedRouters: splitList(f.trustedRouters),
      }
  }
}
