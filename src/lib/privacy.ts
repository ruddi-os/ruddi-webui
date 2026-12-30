// SPDX-License-Identifier: AGPL-3.0-or-later
// The privacy form: how long the history is kept and what it never records.
import type { PrivacyChange, PrivacySettings } from '../api/types.ts'
import type { Messages } from '../i18n/types.ts'
import { joinList, splitList } from './dhcp.ts'
import { wholeNumber } from './dnsSettings.ts'
import { isDomain, isIpAddress, isNetwork } from './net.ts'

export interface PrivacyForm {
  queryDays: string
  statsDays: string
  maxMib: string
  excludeClients: string
  excludeDomains: string
}

export const privacyForm = (p: PrivacySettings): PrivacyForm => ({
  queryDays: String(p.queryDays),
  statsDays: String(p.statsDays),
  maxMib: String(p.maxMib),
  excludeClients: joinList(p.excludeClients),
  excludeDomains: joinList(p.excludeDomains),
})

export function privacyProblems(f: PrivacyForm, t: Messages): Partial<PrivacyForm> {
  const out: Partial<PrivacyForm> = {}
  if (wholeNumber(f.queryDays) === null) out.queryDays = t.dns.needNumber
  if (!wholeNumber(f.statsDays)) out.statsDays = t.dns.needStatsDays
  const mib = wholeNumber(f.maxMib)
  if (mib === null || (mib > 0 && mib < 8)) out.maxMib = t.dns.needMib
  if (!splitList(f.excludeClients).every((c) => isIpAddress(c) || isNetwork(c))) {
    out.excludeClients = t.dns.needNetworkOrAddress
  }
  if (!splitList(f.excludeDomains).every((d) => isDomain(d.replace(/^\*\./, '')))) {
    out.excludeDomains = t.dns.needDomain
  }
  return out
}

export const privacyChange = (f: PrivacyForm): PrivacyChange => ({
  queryDays: wholeNumber(f.queryDays) ?? 0,
  statsDays: wholeNumber(f.statsDays) ?? 1,
  maxMib: wholeNumber(f.maxMib) ?? 0,
  excludeClients: splitList(f.excludeClients),
  excludeDomains: splitList(f.excludeDomains),
})
