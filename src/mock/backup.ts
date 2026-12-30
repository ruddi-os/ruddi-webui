// SPDX-License-Identifier: AGPL-3.0-or-later
// Backups in the mock: a small TOML file with some of the settings, a check that
// says what a restore would change, part by part, and a restore of the parts the
// owner picks. The real file has every setting; this one has enough to show how
// it works.
import type { BackupCheck, BackupChange, BackupPart, Part, Restore } from '../api/types.ts'
import { invalid, json, problem, readObject } from './http.ts'

/** Settings as the file writes them: TOML values, and lists of TOML values. */
export interface Snapshot {
  values: Record<string, string>
  lists: Record<string, string[]>
}

const PARTS: readonly Part[] = ['dns', 'dhcp', 'network', 'system', 'updates', 'ssh']
const PART_OF: Record<string, Part> = {
  system: 'system',
  time: 'system',
  dns: 'dns',
  dhcp: 'dhcp',
  network: 'network',
  updates: 'updates',
  ssh: 'ssh',
}
const MAX_BYTES = 1_048_576
const NUMBERS: Record<string, [number, number]> = {
  'dns.block_ttl': [0, 86_400],
  'system.reset_button_gpio': [2, 27],
}

const unquote = (value: string) => (value.startsWith('"') ? (JSON.parse(value) as string) : value)
const quote = (text: string) => JSON.stringify(text)

interface Parsed {
  meta: Record<string, string>
  values: Record<string, string>
  lists: Record<string, string[]>
  tables: Set<string>
  errors: string[]
}

/** Just enough TOML: [tables], key = "string" | number | bool | [one-line arrays]. */
function parse(text: string): Parsed {
  const out: Parsed = { meta: {}, values: {}, lists: {}, tables: new Set(), errors: [] }
  let table = ''
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/\s+#.*$/, '').trim()
    if (!line || line.startsWith('#')) return
    const header = /^\[([a-z_]+)\]$/.exec(line)
    if (header?.[1]) {
      table = header[1]
      out.tables.add(table)
      return
    }
    const pair = /^([a-z_]+)\s*=\s*(.+)$/.exec(line)
    if (!pair?.[1] || !pair[2] || !table) {
      out.errors.push(`Line ${String(i + 1)}: expected a [table] or key = value.`)
      return
    }
    const key = `${table}.${pair[1]}`
    const value = pair[2]
    if (value.startsWith('[')) {
      const inner = value.replace(/^\[|\]$/g, '').trim()
      out.lists[key] = inner ? (inner.match(/"(?:[^"\\]|\\.)*"/g) ?? []) : []
    } else if (/^("(?:[^"\\]|\\.)*"|-?\d+|true|false)$/.test(value)) {
      if (table === 'backup') out.meta[pair[1]] = unquote(value)
      else out.values[key] = value
    } else {
      out.errors.push(
        `Line ${String(i + 1)}: ${key} has a value that isn’t a text, number or true/false.`,
      )
    }
    const range = NUMBERS[key]
    if (range && (!/^\d+$/.test(value) || Number(value) < range[0] || Number(value) > range[1])) {
      out.errors.push(
        `${key}: Must be a whole number from ${String(range[0])} to ${String(range[1])}.`,
      )
    }
  })
  return out
}

export function createBackup(options: {
  now: () => number
  version: () => string
  snapshot: () => Snapshot
  password: (body: Record<string, unknown> | null) => Response | null
  /** Applies the picked parts; true when the file had DHCP on and it stays off here. */
  restore: (
    parts: Part[],
    values: Record<string, string>,
    lists: Record<string, string[]>,
  ) => boolean
}) {
  function file(): string {
    const { values, lists } = options.snapshot()
    const saved = new Date(options.now()).toISOString()
    const hostname = unquote(values['system.hostname'] ?? '"ruddi"')
    const tables = new Map<string, string[]>()
    const add = (key: string, rendered: string) => {
      const [table = '', name = ''] = key.split('.')
      tables.set(table, [...(tables.get(table) ?? []), `${name} = ${rendered}`])
    }
    for (const [key, value] of Object.entries(values)) add(key, value)
    for (const [key, items] of Object.entries(lists)) add(key, `[${items.join(', ')}]`)
    return [
      `# RuDDI settings from ${hostname}, saved ${saved}`,
      '# Not in this file: user accounts, passwords, two-factor secrets, API tokens,',
      '# the Wi-Fi password, the certificate and the query history.',
      '',
      '[backup]',
      `saved_at = ${quote(saved)}`,
      `hostname = ${quote(hostname)}`,
      `version = ${quote(options.version())}`,
      ...[...tables].flatMap(([table, lines]) => ['', `[${table}]`, ...lines]),
      '',
    ].join('\n')
  }

  function check(parsed: Parsed): BackupCheck {
    const { values, lists } = options.snapshot()
    const parts = new Map<Part, BackupChange[]>()
    for (const table of parsed.tables) {
      const part = PART_OF[table]
      if (part && !parts.has(part)) parts.set(part, [])
    }
    for (const [key, after] of Object.entries(parsed.values)) {
      const part = PART_OF[key.split('.')[0] ?? '']
      const before = values[key]
      if (!part || before === after) continue
      parts.get(part)?.push({
        setting: key,
        before: before === undefined ? null : unquote(before),
        after: unquote(after),
        added: 0,
        removed: 0,
        changed: 0,
      })
    }
    for (const [key, after] of Object.entries(parsed.lists)) {
      const part = PART_OF[key.split('.')[0] ?? '']
      const before = lists[key] ?? []
      const added = after.filter((v) => !before.includes(v)).length
      const removed = before.filter((v) => !after.includes(v)).length
      if (!part || (!added && !removed)) continue
      parts.get(part)?.push({ setting: key, before: null, after: null, added, removed, changed: 0 })
    }
    const wifi = parsed.values['network.wifi_ssid']
    return {
      savedAt: parsed.meta.saved_at ?? null,
      hostname: parsed.meta.hostname ?? null,
      version: parsed.meta.version ?? null,
      needsWifiPassphrase:
        wifi !== undefined && wifi !== '""' && wifi !== values['network.wifi_ssid'],
      leftOut: [...parsed.tables].filter((t) => t !== 'backup' && !PART_OF[t]),
      parts: PARTS.filter((p) => parts.has(p)).map((part): BackupPart => ({
        part,
        changes: parts.get(part) ?? [],
      })),
    }
  }

  async function read(
    request: Request,
  ): Promise<{ body: Record<string, unknown>; parsed: Parsed } | Response> {
    const body = await readObject(request)
    const text = typeof body?.file === 'string' ? body.file : null
    if (!body || text === null) return invalid([['/file', 'Give the text of the file.']])
    if (text.length > MAX_BYTES) return problem(413, 'This file is far too long to be a backup')
    const parsed = parse(text)
    if (!parsed.errors.length && !parsed.tables.size) {
      parsed.errors.push('Line 1: this isn’t a RuDDI settings file.')
    }
    if (parsed.errors.length) {
      return invalid(parsed.errors.slice(0, 10).map((e) => ['/file', e] as const))
    }
    return { body, parsed }
  }

  return {
    file,
    async route(method: string, path: string, request: Request, admin: boolean) {
      if (!path.startsWith('/backup')) return null
      if (!admin) return problem(403, 'Read-only role')
      if (method === 'GET' && path === '/backup') {
        const hostname = unquote(options.snapshot().values['system.hostname'] ?? '"ruddi"')
        const day = new Date(options.now()).toISOString().slice(0, 10)
        return new Response(file(), {
          headers: {
            'Content-Type': 'application/toml',
            'Content-Disposition': `attachment; filename="ruddi-settings-${hostname}-${day}.toml"`,
          },
        })
      }
      if (method !== 'POST') return null
      if (path === '/backup/check') {
        const read_ = await read(request)
        return read_ instanceof Response ? read_ : json(check(read_.parsed))
      }
      if (path === '/backup/restore') {
        const read_ = await read(request)
        if (read_ instanceof Response) return read_
        const { body, parsed } = read_
        const refused = options.password(body)
        if (refused) return refused
        const parts = Array.isArray(body.parts)
          ? (body.parts as unknown[]).filter((p): p is Part => PARTS.includes(p as Part))
          : []
        if (!parts.length) return invalid([['/parts', 'Pick at least one part.']])
        const wanted = parts.includes('network') && check(parsed).needsWifiPassphrase
        if (wanted && typeof (body as Partial<Restore>).wifiPassphrase !== 'string') {
          return invalid([
            ['/wifiPassphrase', 'Give the password of the Wi-Fi network in the file.'],
          ])
        }
        const dhcpLeftOff = options.restore(parts, parsed.values, parsed.lists)
        return json({ networkPending: null, dhcpLeftOff })
      }
      return null
    },
  }
}
