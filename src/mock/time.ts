// SPDX-License-Identifier: AGPL-3.0-or-later
// The clock in the mock: synced while a time server answers. New servers leave the
// time service without sources for a few seconds while it starts again. Names
// ending in .invalid and addresses in 192.0.2.0/24 never answer.
import type { ClockState, TimeChange, TimeSettings, TimeSource } from '../api/types.ts'
import { isIpAddress } from '../lib/net.ts'
import { invalid, json, problem, readObject } from './http.ts'

const RESTART_MS = 3000
export const DEFAULT_TIME_SERVERS = ['time.cloudflare.com', 'ntp1.hetzner.de', 'ntp2.hetzner.de']

const zones = (): string[] => {
  const all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  return [...new Set(['UTC', 'Europe/Helsinki', 'Europe/Stockholm', ...all])].sort()
}

const HOST_NAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i
const answers = (server: string) => !server.endsWith('.invalid') && !server.startsWith('192.0.2.')

export function createTime(now: () => number, unsynced: boolean) {
  let settings = { timeZone: 'Europe/Helsinki', servers: DEFAULT_TIME_SERVERS, serveLan: false }
  let changedAt = -Infinity
  // How far the device's clock is from the real time, after a manual setting.
  let skewMs = 0
  let setByHand = false

  // A device whose clock was never set has no internet: no server answers.
  const reachable = (server: string) => !unsynced && answers(server)
  const restarting = () => now() - changedAt < RESTART_MS
  const anyAnswer = () => !restarting() && settings.servers.some(reachable)

  function state(): ClockState {
    if (unsynced && !setByHand) return 'unsynced'
    if (anyAnswer()) return 'synced'
    return 'restored'
  }

  function source(server: string, i: number): TimeSource {
    const ok = reachable(server)
    return {
      server,
      answering: ok,
      offsetMs: ok ? Math.round((0.2 + i * 0.35) * 100) / 100 : null,
      delayMs: ok ? 9 + i * 7.5 : null,
      lastAnswer: ok ? new Date(now() - (20 + i * 9) * 1000).toISOString() : null,
    }
  }

  function view(): TimeSettings {
    const s = state()
    return {
      now: new Date(now() + (s === 'synced' ? 0 : skewMs)).toISOString(),
      state: s,
      offsetMs: s === 'synced' ? 0.4 : null,
      timeZone: settings.timeZone,
      servers: settings.servers,
      isDefault: settings.servers.join() === DEFAULT_TIME_SERVERS.join(),
      serveLan: settings.serveLan,
      sources: restarting() ? null : settings.servers.map(source),
    }
  }

  async function change(request: Request): Promise<Response> {
    const body = (await readObject(request)) as Partial<Record<keyof TimeChange, unknown>> | null
    if (!body) return problem(400, 'Expected a JSON object')
    const errors: [string, string][] = []
    const zone = body.timeZone
    if (zone !== undefined && (typeof zone !== 'string' || !zones().includes(zone))) {
      errors.push(['/timeZone', 'Pick a time zone from the list.'])
    }
    let servers: string[] | undefined
    if (body.servers !== undefined) {
      servers = Array.isArray(body.servers) ? body.servers.map((s) => String(s).trim()) : []
      if (servers.length < 1 || servers.length > 8)
        errors.push(['/servers', 'Give 1 to 8 servers.'])
      servers.forEach((server, i) => {
        if (!isIpAddress(server) && !HOST_NAME.test(server)) {
          errors.push([`/servers/${String(i)}`, `"${server}" is not an address or a name.`])
        }
      })
    }
    if (body.serveLan !== undefined && typeof body.serveLan !== 'boolean') {
      errors.push(['/serveLan', 'Use true or false.'])
    }
    if (errors.length) return invalid(errors)
    if (servers && servers.join() !== settings.servers.join()) changedAt = now()
    settings = {
      timeZone: typeof zone === 'string' ? zone : settings.timeZone,
      servers: servers ?? settings.servers,
      serveLan: typeof body.serveLan === 'boolean' ? body.serveLan : settings.serveLan,
    }
    return json(view())
  }

  async function set(request: Request): Promise<Response> {
    const body = await readObject(request)
    const time = typeof body?.time === 'string' ? Date.parse(body.time) : NaN
    if (Number.isNaN(time)) return invalid([['/time', 'Give a time such as 2026-12-28T15:40:00Z.']])
    if (state() === 'synced') {
      return problem(409, 'The clock is synced', {}, undefined, 'It follows the time servers.')
    }
    skewMs = time - now()
    setByHand = true
    return json(view())
  }

  return {
    state,
    settings: () => settings,
    restore(next: Partial<typeof settings>) {
      if (next.servers && next.servers.join() !== settings.servers.join()) changedAt = now()
      settings = { ...settings, ...next }
    },
    async route(method: string, path: string, request: Request, admin: boolean) {
      if (!path.startsWith('/time')) return null
      if (method !== 'GET' && !admin) return problem(403, 'Read-only role')
      switch (`${method} ${path}`) {
        case 'GET /time':
          return json(view())
        case 'PATCH /time':
          return change(request)
        case 'POST /time/set':
          return set(request)
        case 'GET /time/zones':
          return json({ items: zones() })
      }
      return null
    },
  }
}
