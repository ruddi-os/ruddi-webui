// SPDX-License-Identifier: AGPL-3.0-or-later
// Upstream DNS servers as the device stores them: `IP`, `IP:port`,
// `tls://IP[:port]#name` or `https://IP[:port]/path#name`. Always an address,
// never a name: the device would need DNS to find the server.
import type { UpstreamProtocol, Upstreams } from '../api/types.ts'
import { parseIpv4 } from './net.ts'

export interface ParsedServer {
  protocol: UpstreamProtocol
  ip: string
  port: number
  tlsName: string | null
  path: string | null
}

/** Why a server text can't be used. */
export type ServerProblem = 'name' | 'tlsName' | 'format'

const PORTS: Record<UpstreamProtocol, number> = { udp: 53, tls: 853, https: 443 }
const HOST_NAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/i

/** An IPv4 address, or an IPv6 one in brackets as in [2620:fe::fe]. */
function hostOf(text: string): string | null {
  if (parseIpv4(text)) return text
  const v6 = /^\[([0-9a-f:.]+)\]$/i.exec(text)
  return v6?.[1]?.includes(':') ? v6[1] : null
}

export function parseServer(input: string): ParsedServer | ServerProblem {
  const text = input.trim()
  const scheme = /^(tls|https):\/\//i.exec(text)
  const protocol: UpstreamProtocol = scheme ? (scheme[1]?.toLowerCase() as 'tls' | 'https') : 'udp'
  let rest = scheme ? text.slice(scheme[0].length) : text
  let tlsName: string | null = null
  if (protocol !== 'udp') {
    const hash = rest.lastIndexOf('#')
    if (hash < 0) return 'tlsName'
    tlsName = rest.slice(hash + 1)
    rest = rest.slice(0, hash)
    if (!HOST_NAME.test(tlsName)) return 'tlsName'
  }
  let path: string | null = null
  if (protocol === 'https') {
    const slash = rest.indexOf('/')
    path = slash < 0 ? '/dns-query' : rest.slice(slash)
    rest = slash < 0 ? rest : rest.slice(0, slash)
  }
  const port = /^(.*):(\d{1,5})$/.exec(rest)
  const hostText = port && !rest.endsWith(']') ? (port[1] ?? '') : rest
  const ip = hostOf(hostText)
  if (!ip) return HOST_NAME.test(hostText) ? 'name' : 'format'
  const number = port && !rest.endsWith(']') ? Number(port[2]) : PORTS[protocol]
  if (number < 1 || number > 65535) return 'format'
  return { protocol, ip, port: number, tlsName, path }
}

export const isServerProblem = (v: ParsedServer | ServerProblem): v is ServerProblem =>
  typeof v === 'string'

/** The preset whose servers are in use, or 'own'. The default preset wins a tie. */
export function choiceFor(upstreams: Upstreams): string {
  const inUse = upstreams.servers.map((s) => s.server).join('\n')
  const matches = upstreams.presets.filter((p) => p.servers.join('\n') === inUse)
  const preferred = upstreams.isDefault ? matches.find((p) => p.id === 'default') : undefined
  return (preferred ?? matches[0])?.id ?? 'own'
}
