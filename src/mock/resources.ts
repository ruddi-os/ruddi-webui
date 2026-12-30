// SPDX-License-Identifier: AGPL-3.0-or-later
// Mock of the M5 resources: first-boot setup, your account, users, API tokens,
// groups, list subscriptions, rules, clients, local DNS and tools. Everything lives
// in memory and resets on reload. Validation follows the draft contract so the UI's
// error handling is exercised.
import type {
  Account,
  ApiToken,
  Client,
  DomainRule,
  ExplainMatch,
  Explanation,
  Forwarder,
  Group,
  ListCatalog,
  ListSubscription,
  ListSubscriptions,
  LocalRecord,
  LookupResult,
  RecoveryCodes,
  Role,
  Session,
  TokenScope,
  TotpSetup,
  UserAccount,
} from '../api/types.ts'
import { CATALOG, CATALOG_CHECKED } from './catalog.ts'
import { serverError, silent } from './dns.ts'
import { isServerProblem, parseServer } from '../lib/upstream.ts'
import { BLOCKED, CLIENTS } from './data.ts'
import { invalid, json, noContent, problem, randomToken, readObject } from './http.ts'
import { DEMO_SETUP_CODE } from '../lib/demo.ts'
import { isReservedName } from '../lib/net.ts'

const PREFIX = '/api/v1'
const USERNAME = /^[a-z][a-z0-9_-]{0,63}$/
const MIN_PASSWORD = 12
const TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DP'
const SPECIAL = ['use-application-dns.net', 'mask.icloud.com', 'mask-h2.icloud.com']

export interface ResourceOptions {
  now: () => number
  lists: ListSubscription[]
  unclaimed: boolean
  hostname: string
  /** Two-factor default for accounts the mock hasn't seen yet. */
  twoFactor: (username: string) => boolean
  /** The resource profile in use, for the lists the catalog recommends. */
  profile: () => 'lite' | 'standard'
  /** The upstream servers in the settings, for a lookup through one server. */
  upstreams: () => readonly string[]
}

/** Entries the lists may have together before the device can't compile them. */
const ENTRY_BUDGET = { lite: 1_000_000, standard: 3_000_000 }

export interface SessionControl {
  current: () => Session | null
  start: (name: string, role: Role) => Session
}

type Route = (request: Request, params: Record<string, string>, url: URL) => Promise<Response>

interface UserState extends UserAccount {
  recoveryCodesLeft: number
  passwordChangedAt: string | null
}

export function createResources(options: ResourceOptions, sessions: SessionControl) {
  const { now, lists } = options
  const iso = (ms = now()) => new Date(ms).toISOString()
  const ago = (hours: number) => iso(now() - hours * 3_600_000)
  let nextId = 100
  const newId = (prefix: string) => `${prefix}${String(++nextId)}`

  let claimed = !options.unclaimed
  const users = new Map<string, UserState>()
  if (claimed) {
    addUser('admin', 'admin', options.twoFactor('admin'), ago(24 * 40))
    addUser('viewer', 'read_only', options.twoFactor('viewer'), ago(24 * 12))
  }
  let pendingTotp: { user: string; expiresAt: number } | null = null

  const groups: Group[] = [
    {
      id: 'default',
      name: 'Default',
      description: 'Every client starts here.',
      isDefault: true,
      clients: 0,
    },
    {
      id: 'kids',
      name: 'Kids',
      description: 'Stricter lists for the children’s devices.',
      isDefault: false,
      clients: 0,
    },
  ]

  const rules: DomainRule[] = [
    rule('r1', 'block', 'exact', 'beacon.example.net', 'Seen in the query log', ['default'], 41),
    rule('r2', 'block', 'regex', '^pixel\\.', 'Tracking pixels', ['default', 'kids'], 18),
    rule('r3', 'allow', 'subtree', 'school.example.fi', 'School portal', ['kids'], 230),
    rule('r4', 'allow', 'exact', 'login.bank.example', '', ['default', 'kids'], 12),
  ]

  // The seventh device made up its MAC address, as phones do: no maker then.
  const MACS = [
    'd8:3a:dd',
    'b8:27:eb',
    '3c:22:fb',
    'f0:f6:c1',
    '00:11:32',
    '68:57:2d',
    '06:8d:1e',
    null,
  ]
  const VENDORS = ['Samsung', 'Apple', 'Dell', 'Sonos', 'Synology', 'Ecobee', null, 'Lenovo']
  const clients: Client[] = [
    ...CLIENTS.map((c, i) => ({
      id: `c${String(i + 1)}`,
      ip: c.ip,
      addresses: [c.ip],
      mac: MACS[i] ? `${MACS[i] ?? ''}:${hex(i * 37)}:${hex(i * 11 + 5)}:${hex(i * 3 + 9)}` : null,
      name: i === 1 ? 'Anna’s phone' : null,
      hostname: c.name,
      vendor: VENDORS[i] ?? null,
      randomMac: i === 6,
      // The NAS has a fixed address from RuDDI's DHCP server.
      dhcp: i === 4 ? ('fixed' as const) : null,
      groups: c.name === 'tablet.home.arpa' ? ['kids'] : ['default'],
      firstSeen: ago(24 * (30 - i * 3)),
      lastSeen: ago(i === 6 ? 26 : i * 0.1),
      queries24h: c.weight * 1180 + i * 37,
      blocked24h: Math.round(c.weight * 1180 * (0.08 + i * 0.03)),
    })),
    // Seen on the network, but it never asked RuDDI anything.
    {
      id: 'c9',
      ip: '192.168.1.35',
      addresses: ['192.168.1.35'],
      mac: '00:80:77:3a:51:c2',
      name: null,
      hostname: 'printer.home.arpa',
      vendor: 'Brother',
      randomMac: false,
      dhcp: null,
      groups: ['default'],
      firstSeen: ago(24 * 12),
      lastSeen: ago(0.3),
      queries24h: 0,
      blocked24h: 0,
    },
  ]

  const localDomain = 'home.arpa'
  const records: LocalRecord[] = [
    { id: 'h1', name: 'nas.home.arpa', type: 'A', value: '192.168.1.30', ttl: 300, comment: '' },
    { id: 'h2', name: 'nas.home.arpa', type: 'AAAA', value: 'fd00::30', ttl: 300, comment: '' },
    {
      id: 'h3',
      name: 'printer.home.arpa',
      type: 'A',
      value: '192.168.1.35',
      ttl: 300,
      comment: 'Office printer',
    },
    {
      id: 'h4',
      name: 'media.home.arpa',
      type: 'CNAME',
      value: 'nas.home.arpa',
      ttl: 300,
      comment: '',
    },
  ]
  const forwarders: Forwarder[] = [
    { id: 'f1', zone: 'lan', servers: ['192.168.1.1'], comment: 'Router' },
    { id: 'f2', zone: '192.168.1.0/24', servers: ['192.168.1.1'], comment: 'Router reverse zone' },
  ]

  const tokens: ApiToken[] = [
    {
      id: 't1',
      name: 'Home automation',
      scope: 'blocking',
      owner: 'admin',
      createdAt: ago(24 * 20),
      lastUsedAt: ago(2),
      expiresAt: null,
    },
  ]

  function addUser(name: string, role: Role, totpEnabled: boolean, createdAt = iso()): UserState {
    const user: UserState = {
      name,
      role,
      totpEnabled,
      createdAt,
      lastSignIn: null,
      recoveryCodesLeft: totpEnabled ? 10 : 0,
      passwordChangedAt: null,
    }
    users.set(name, user)
    return user
  }

  function rule(
    id: string,
    action: DomainRule['action'],
    match: DomainRule['match'],
    value: string,
    comment: string,
    groupIds: string[],
    hits: number,
  ): DomainRule {
    return {
      id,
      action,
      match,
      value,
      comment,
      enabled: true,
      queryTypes: [],
      invert: false,
      reply: '',
      groups: groupIds,
      createdAt: ago(24 * 9),
      hits24h: hits,
    }
  }

  function withCounts(group: Group): Group {
    return { ...group, clients: clients.filter((c) => c.groups.includes(group.id)).length }
  }

  // Lists added in this session finish their first download after 3 seconds.
  const pendingSince = new Map<string, number>()
  function listSubscriptions(): ListSubscriptions {
    const items = lists.map(listView)
    const budget = ENTRY_BUDGET[options.profile()]
    const entries = items.filter((l) => l.enabled).reduce((sum, l) => sum + l.health.entries, 0)
    return {
      items,
      tooLarge:
        entries > budget
          ? `too many rules: more than ${String(budget)}, the most this device can compile`
          : null,
    }
  }

  function listView(list: ListSubscription): ListSubscription {
    const started = pendingSince.get(list.id)
    if (started !== undefined && now() - started >= 3000) {
      pendingSince.delete(list.id)
      list.health = {
        state: 'ok',
        lastSuccess: iso(started + 3000),
        entries:
          CATALOG.find((c) => c.url === list.url)?.entries ??
          1000 + ((list.url.length * 7919) % 90_000),
        invalidLines: 0,
        lastError: null,
      }
    }
    return list
  }

  // --- Validation ---------------------------------------------------------------------
  type Errors = [string, string][]

  function groupErrors(value: unknown, errors: Errors, required: boolean) {
    if (value === undefined && !required) return
    if (!Array.isArray(value) || value.length === 0) {
      errors.push(['/groups', 'Choose at least one group.'])
    } else if (!value.every((id) => typeof id === 'string' && groups.some((g) => g.id === id))) {
      errors.push(['/groups', 'Unknown group.'])
    }
  }

  function text(value: unknown, max: number): string | null {
    return typeof value === 'string' && value.length <= max ? value : null
  }

  function ruleErrors(body: Record<string, unknown>, partial: boolean): Errors {
    const errors: Errors = []
    const has = (key: string) => !partial || key in body
    if (has('action') && body.action !== 'allow' && body.action !== 'block') {
      errors.push(['/action', 'Choose allow or block.'])
    }
    const match = body.match ?? 'exact'
    if (has('match') && match !== 'exact' && match !== 'subtree' && match !== 'regex') {
      errors.push(['/match', 'Choose exact, subtree or regex.'])
    }
    if (has('value')) {
      const value = typeof body.value === 'string' ? body.value.trim() : ''
      if (!value || value.length > 255) errors.push(['/value', 'Enter a domain or pattern.'])
      else if (match === 'regex') {
        try {
          new RegExp(value)
        } catch {
          errors.push(['/value', 'This regular expression is not valid.'])
        }
      } else if (!isDomain(value)) {
        errors.push(['/value', 'Enter a domain name such as ads.example.com.'])
      }
    }
    groupErrors(body.groups, errors, !partial)
    return errors
  }

  // --- Routes --------------------------------------------------------------------------
  const open: [string, string, Route][] = [
    [
      'GET',
      '/setup',
      () =>
        Promise.resolve(
          json({ state: claimed ? 'claimed' : 'unclaimed', hostname: options.hostname }),
        ),
    ],
    [
      'POST',
      '/setup/claim',
      async (request) => {
        if (claimed) return problem(409, 'Already claimed')
        const body = (await readObject(request)) ?? {}
        const code = typeof body.setupCode === 'string' ? body.setupCode : ''
        if (normaliseCode(code) !== normaliseCode(DEMO_SETUP_CODE)) {
          return problem(401, 'Wrong setup code')
        }
        const errors: Errors = []
        const username = typeof body.username === 'string' ? body.username : ''
        if (!USERNAME.test(username)) {
          errors.push([
            '/username',
            'Use lowercase letters, digits, _ or -, starting with a letter.',
          ])
        }
        if (typeof body.password !== 'string' || body.password.length < MIN_PASSWORD) {
          errors.push(['/password', `Use at least ${String(MIN_PASSWORD)} characters.`])
        }
        if (errors.length) return invalid(errors)
        claimed = true
        addUser(username, 'admin', false)
        return json(sessions.start(username, 'admin'), 201)
      },
    ],
  ]

  const routes: [string, string, Route, 'any' | 'admin'][] = [
    // Your account
    [
      'GET',
      '/account',
      () => {
        const user = me()
        const account: Account = {
          user: { name: user.name, role: user.role },
          totpEnabled: user.totpEnabled,
          recoveryCodesLeft: user.recoveryCodesLeft,
          passwordChangedAt: user.passwordChangedAt,
        }
        return Promise.resolve(json(account))
      },
      'any',
    ],
    [
      'POST',
      '/account/password',
      async (request) => {
        const body = (await readObject(request)) ?? {}
        const errors: Errors = []
        if (body.currentPassword === 'wrong' || typeof body.currentPassword !== 'string') {
          errors.push(['/currentPassword', 'Your current password is wrong.'])
        }
        if (typeof body.newPassword !== 'string' || body.newPassword.length < MIN_PASSWORD) {
          errors.push(['/newPassword', `Use at least ${String(MIN_PASSWORD)} characters.`])
        }
        if (errors.length) return invalid(errors)
        me().passwordChangedAt = iso()
        return noContent()
      },
      'any',
    ],
    [
      'POST',
      '/account/totp',
      async (request) => {
        const wrong = await checkPassword(request)
        if (wrong) return wrong
        const user = me()
        if (user.totpEnabled) return problem(409, 'Two-factor sign-in is already on')
        pendingTotp = { user: user.name, expiresAt: now() + 10 * 60_000 }
        const label = encodeURIComponent(`RuDDI OS (${options.hostname}):${user.name}`)
        const setup: TotpSetup = {
          secret: TOTP_SECRET,
          otpauthUri: `otpauth://totp/${label}?secret=${TOTP_SECRET}&issuer=RuDDI%20OS&algorithm=SHA1&digits=6&period=30`,
          expiresAt: iso(pendingTotp.expiresAt),
        }
        return json(setup)
      },
      'any',
    ],
    [
      'POST',
      '/account/totp/confirm',
      async (request) => {
        const body = (await readObject(request)) ?? {}
        const user = me()
        if (pendingTotp?.user !== user.name || pendingTotp.expiresAt <= now()) {
          return invalid([['/code', 'Start again: the setup expired.']])
        }
        if (
          typeof body.code !== 'string' ||
          !/^[0-9]{6}$/.test(body.code) ||
          body.code === '000000'
        ) {
          return invalid([['/code', 'Wrong code.']])
        }
        pendingTotp = null
        user.totpEnabled = true
        return json(newRecoveryCodes(user))
      },
      'any',
    ],
    [
      'POST',
      '/account/totp/disable',
      async (request) => {
        const wrong = await checkPassword(request)
        if (wrong) return wrong
        const user = me()
        user.totpEnabled = false
        user.recoveryCodesLeft = 0
        return noContent()
      },
      'any',
    ],
    [
      'POST',
      '/account/recovery-codes',
      async (request) => {
        const wrong = await checkPassword(request)
        if (wrong) return wrong
        const user = me()
        if (!user.totpEnabled) return problem(409, 'Two-factor sign-in is off')
        return json(newRecoveryCodes(user))
      },
      'any',
    ],
    // Users
    [
      'GET',
      '/users',
      () => Promise.resolve(json({ items: [...users.values()].map(publicUser) })),
      'admin',
    ],
    [
      'POST',
      '/users',
      async (request) => {
        const body = (await readObject(request)) ?? {}
        const errors: Errors = []
        const name = typeof body.name === 'string' ? body.name : ''
        if (!USERNAME.test(name)) {
          errors.push(['/name', 'Use lowercase letters, digits, _ or -, starting with a letter.'])
        }
        if (body.role !== 'admin' && body.role !== 'read_only')
          errors.push(['/role', 'Choose a role.'])
        if (typeof body.password !== 'string' || body.password.length < MIN_PASSWORD) {
          errors.push(['/password', `Use at least ${String(MIN_PASSWORD)} characters.`])
        }
        if (errors.length) return invalid(errors)
        if (users.has(name)) return problem(409, 'That name is taken')
        const created = addUser(name, body.role as Role, false)
        return json(publicUser(created), 201)
      },
      'admin',
    ],
    [
      'PATCH',
      '/users/:name',
      async (request, { name = '' }) => {
        const user = users.get(name)
        if (!user) return problem(404, 'No such user')
        const body = (await readObject(request)) ?? {}
        const errors: Errors = []
        if ('role' in body && body.role !== 'admin' && body.role !== 'read_only') {
          errors.push(['/role', 'Choose a role.'])
        }
        if (
          'password' in body &&
          (typeof body.password !== 'string' || body.password.length < MIN_PASSWORD)
        ) {
          errors.push(['/password', `Use at least ${String(MIN_PASSWORD)} characters.`])
        }
        if (errors.length) return invalid(errors)
        if (body.role === 'read_only' && user.role === 'admin' && adminCount() === 1) {
          return problem(409, 'There must be at least one admin')
        }
        if (body.role === 'admin' || body.role === 'read_only') user.role = body.role
        if (body.resetTotp === true) {
          user.totpEnabled = false
          user.recoveryCodesLeft = 0
        }
        return json(publicUser(user))
      },
      'admin',
    ],
    [
      'DELETE',
      '/users/:name',
      (_request, { name = '' }) => {
        const user = users.get(name)
        if (!user) return Promise.resolve(problem(404, 'No such user'))
        if (name === me().name) return Promise.resolve(problem(409, 'You can’t remove yourself'))
        if (user.role === 'admin' && adminCount() === 1) {
          return Promise.resolve(problem(409, 'There must be at least one admin'))
        }
        users.delete(name)
        return Promise.resolve(noContent())
      },
      'admin',
    ],
    // API tokens
    ['GET', '/tokens', () => Promise.resolve(json({ items: tokens })), 'admin'],
    [
      'POST',
      '/tokens',
      async (request) => {
        const body = (await readObject(request)) ?? {}
        const errors: Errors = []
        const name = text(body.name, 64)?.trim()
        if (!name) errors.push(['/name', 'Give the token a name.'])
        const scopes: TokenScope[] = ['read', 'blocking', 'admin']
        if (!scopes.includes(body.scope as TokenScope)) errors.push(['/scope', 'Choose a scope.'])
        const days = body.expiresInDays ?? null
        if (days !== null && (typeof days !== 'number' || days < 1 || days > 3650)) {
          errors.push(['/expiresInDays', 'Use 1 to 3650 days.'])
        }
        if (errors.length || !name) return invalid(errors)
        const token: ApiToken = {
          id: newId('t'),
          name,
          scope: body.scope as TokenScope,
          owner: me().name,
          createdAt: iso(),
          lastUsedAt: null,
          expiresAt: typeof days === 'number' ? iso(now() + days * 86_400_000) : null,
        }
        tokens.push(token)
        return json(
          { token, secret: `ruddi_${randomToken()}${randomToken()}${randomToken()}` },
          201,
        )
      },
      'admin',
    ],
    [
      'DELETE',
      '/tokens/:id',
      (_request, { id }) => Promise.resolve(remove(tokens, id, 'No such token')),
      'admin',
    ],
    // Groups
    ['GET', '/groups', () => Promise.resolve(json({ items: groups.map(withCounts) })), 'any'],
    [
      'POST',
      '/groups',
      async (request) => {
        const body = (await readObject(request)) ?? {}
        const name = text(body.name, 64)?.trim()
        if (!name) return invalid([['/name', 'Give the group a name.']])
        if (groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
          return invalid([['/name', 'A group with this name exists.']])
        }
        const group: Group = {
          id: newId('g'),
          name,
          description: text(body.description, 200) ?? '',
          isDefault: false,
          clients: 0,
        }
        groups.push(group)
        return json(group, 201)
      },
      'admin',
    ],
    [
      'PATCH',
      '/groups/:id',
      async (request, { id }) => {
        const group = groups.find((g) => g.id === id)
        if (!group) return problem(404, 'No such group')
        const body = (await readObject(request)) ?? {}
        if ('name' in body) {
          const name = text(body.name, 64)?.trim()
          if (!name) return invalid([['/name', 'Give the group a name.']])
          group.name = name
        }
        if ('description' in body) group.description = text(body.description, 200) ?? ''
        return json(withCounts(group))
      },
      'admin',
    ],
    [
      'DELETE',
      '/groups/:id',
      (_request, { id }) => {
        const group = groups.find((g) => g.id === id)
        if (!group) return Promise.resolve(problem(404, 'No such group'))
        if (group.isDefault)
          return Promise.resolve(problem(409, 'The default group can’t be removed'))
        for (const holder of [...clients, ...lists, ...rules]) {
          holder.groups = holder.groups.filter((g) => g !== id)
          if (holder.groups.length === 0) holder.groups = ['default']
        }
        return Promise.resolve(remove(groups, id, 'No such group'))
      },
      'admin',
    ],
    // Lists
    ['GET', '/lists', () => Promise.resolve(json(listSubscriptions())), 'any'],
    [
      'GET',
      '/lists/catalog',
      () => {
        const profile = options.profile()
        const catalog: ListCatalog = {
          checked: CATALOG_CHECKED,
          items: CATALOG.map(({ recommendedFor, ...item }) => ({
            ...item,
            recommended: recommendedFor.includes(profile),
            subscribed: lists.some((l) => l.url === item.url),
          })),
        }
        return Promise.resolve(json(catalog))
      },
      'any',
    ],
    [
      'POST',
      '/lists',
      async (request) => {
        const body = (await readObject(request)) ?? {}
        const errors: Errors = []
        const url = parseListUrl(body.url)
        if (!url)
          errors.push(['/url', 'Use an https:// address (http:// only for the local network).'])
        if (body.kind !== 'block' && body.kind !== 'allow')
          errors.push(['/kind', 'Choose block or allow.'])
        groupErrors(body.groups, errors, true)
        if (errors.length || !url) return invalid(errors)
        if (lists.some((l) => l.url === url.href)) return problem(409, 'Already subscribed')
        const list: ListSubscription = {
          id: newId('l'),
          name: listName(body.name, url),
          url: url.href,
          kind: body.kind as ListSubscription['kind'],
          enabled: body.enabled !== false,
          groups: body.groups as string[],
          health: {
            state: 'pending',
            lastSuccess: null,
            entries: 0,
            invalidLines: 0,
            lastError: null,
          },
        }
        lists.push(list)
        pendingSince.set(list.id, now())
        return json(list, 201)
      },
      'admin',
    ],
    [
      'POST',
      '/lists/refresh',
      () => {
        for (const list of lists) {
          if (list.enabled && list.health.state !== 'error') list.health.lastSuccess = iso()
        }
        return Promise.resolve(json({ startedAt: iso() }, 202))
      },
      'admin',
    ],
    [
      'PATCH',
      '/lists/:id',
      async (request, { id }) => {
        const list = lists.find((l) => l.id === id)
        if (!list) return problem(404, 'No such list')
        const body = (await readObject(request)) ?? {}
        const errors: Errors = []
        if ('kind' in body && body.kind !== 'block' && body.kind !== 'allow') {
          errors.push(['/kind', 'Choose block or allow.'])
        }
        if ('name' in body && !text(body.name, 100)?.trim())
          errors.push(['/name', 'Give the list a name.'])
        groupErrors(body.groups, errors, false)
        if (errors.length) return invalid(errors)
        if (typeof body.name === 'string') list.name = body.name.trim()
        if (body.kind === 'block' || body.kind === 'allow') list.kind = body.kind
        if (Array.isArray(body.groups)) list.groups = body.groups as string[]
        if (typeof body.enabled === 'boolean') list.enabled = body.enabled
        return json(listView(list))
      },
      'admin',
    ],
    [
      'DELETE',
      '/lists/:id',
      (_request, { id }) => Promise.resolve(remove(lists, id, 'No such list')),
      'admin',
    ],
    // Rules
    ['GET', '/rules', () => Promise.resolve(json({ items: rules })), 'any'],
    [
      'POST',
      '/rules',
      async (request) => {
        const body = (await readObject(request)) ?? {}
        const errors = ruleErrors(body, false)
        if (errors.length) return invalid(errors)
        const created: DomainRule = {
          id: newId('r'),
          action: body.action as DomainRule['action'],
          match: (body.match ?? 'exact') as DomainRule['match'],
          value: String(body.value).trim().toLowerCase(),
          comment: text(body.comment, 200) ?? '',
          enabled: body.enabled !== false,
          queryTypes: [],
          invert: false,
          reply: '',
          groups: body.groups as string[],
          createdAt: iso(),
          hits24h: 0,
        }
        rules.push(created)
        return json(created, 201)
      },
      'admin',
    ],
    [
      'PATCH',
      '/rules/:id',
      async (request, { id }) => {
        const found = rules.find((r) => r.id === id)
        if (!found) return problem(404, 'No such rule')
        const body = (await readObject(request)) ?? {}
        const errors = ruleErrors({ match: found.match, ...body }, true)
        if (errors.length) return invalid(errors)
        if (body.action === 'allow' || body.action === 'block') found.action = body.action
        if (body.match === 'exact' || body.match === 'subtree' || body.match === 'regex')
          found.match = body.match
        if (typeof body.value === 'string') found.value = body.value.trim().toLowerCase()
        if (typeof body.comment === 'string') found.comment = body.comment
        if (typeof body.enabled === 'boolean') found.enabled = body.enabled
        if (Array.isArray(body.groups)) found.groups = body.groups as string[]
        return json(found)
      },
      'admin',
    ],
    [
      'DELETE',
      '/rules/:id',
      (_request, { id }) => Promise.resolve(remove(rules, id, 'No such rule')),
      'admin',
    ],
    // Clients
    ['GET', '/clients', () => Promise.resolve(json({ items: clients })), 'any'],
    [
      'PATCH',
      '/clients/:id',
      async (request, { id }) => {
        const client = clients.find((c) => c.id === id)
        if (!client) return problem(404, 'No such client')
        const body = (await readObject(request)) ?? {}
        const errors: Errors = []
        if ('name' in body && body.name !== null && text(body.name, 64) === null) {
          errors.push(['/name', 'Use at most 64 characters.'])
        }
        groupErrors(body.groups, errors, false)
        if (errors.length) return invalid(errors)
        if ('name' in body)
          client.name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null
        if (Array.isArray(body.groups)) client.groups = body.groups as string[]
        return json(client)
      },
      'admin',
    ],
    // Local DNS
    [
      'GET',
      '/local-dns/records',
      () => Promise.resolve(json({ localDomain, items: records })),
      'any',
    ],
    [
      'POST',
      '/local-dns/records',
      async (request) => {
        const parsed = parseRecord((await readObject(request)) ?? {})
        if ('errors' in parsed) return invalid(parsed.errors)
        const conflict = recordConflict(parsed.record)
        if (conflict) return problem(409, conflict)
        const created = { ...parsed.record, id: newId('h') }
        records.push(created)
        return json(created, 201)
      },
      'admin',
    ],
    [
      'PATCH',
      '/local-dns/records/:id',
      async (request, { id }) => {
        const found = records.find((r) => r.id === id)
        if (!found) return problem(404, 'No such record')
        const parsed = parseRecord({ ...found, ...((await readObject(request)) ?? {}) })
        if ('errors' in parsed) return invalid(parsed.errors)
        const conflict = recordConflict(parsed.record, id)
        if (conflict) return problem(409, conflict)
        Object.assign(found, parsed.record)
        return json(found)
      },
      'admin',
    ],
    [
      'DELETE',
      '/local-dns/records/:id',
      (_request, { id }) => Promise.resolve(remove(records, id, 'No such record')),
      'admin',
    ],
    ['GET', '/local-dns/forwarders', () => Promise.resolve(json({ items: forwarders })), 'any'],
    [
      'POST',
      '/local-dns/forwarders',
      async (request) => {
        const body = (await readObject(request)) ?? {}
        const errors: Errors = []
        const zone = typeof body.zone === 'string' ? body.zone.trim().toLowerCase() : ''
        if (!isDomain(zone) && !isCidr(zone)) {
          errors.push(['/zone', 'Enter a domain such as lan, or a network such as 192.168.1.0/24.'])
        } else if (isReservedName(zone)) {
          errors.push(['/zone', `"${zone}" is a reserved name.`])
        }
        const servers = Array.isArray(body.servers)
          ? body.servers.filter((s) => typeof s === 'string')
          : []
        if (servers.length === 0 || servers.length > 4 || !servers.every((s) => isIp(s.trim()))) {
          errors.push(['/servers', 'Enter one to four IP addresses.'])
        }
        if (errors.length) return invalid(errors)
        const created: Forwarder = {
          id: newId('f'),
          zone,
          servers: servers.map((s) => s.trim()),
          comment: text(body.comment, 200) ?? '',
        }
        forwarders.push(created)
        return json(created, 201)
      },
      'admin',
    ],
    [
      'DELETE',
      '/local-dns/forwarders/:id',
      (_request, { id }) => Promise.resolve(remove(forwarders, id, 'No such forwarder')),
      'admin',
    ],
    // Tools
    [
      'POST',
      '/tools/lookup',
      async (request) => {
        const body = (await readObject(request)) ?? {}
        const name =
          typeof body.name === 'string' ? body.name.trim().toLowerCase().replace(/\.$/, '') : ''
        if (!isDomain(name)) return invalid([['/name', 'Enter a domain name.']])
        const type = typeof body.type === 'string' && body.type ? body.type.toUpperCase() : 'A'
        if (body.via !== 'server') return json(lookup(name, type, body.via === 'upstreams'))
        const server = typeof body.server === 'string' ? body.server.trim() : ''
        const error = server ? serverError(server) : 'Choose a server.'
        if (error) return invalid([['/server', error]])
        const known = options.upstreams().includes(server)
        if (!known && sessions.current()?.user.role !== 'admin') {
          return problem(403, 'Only an admin can ask a server that is not in the settings')
        }
        const ip = parseServer(server)
        if (!isServerProblem(ip) && silent(ip.ip)) {
          return json({
            rcode: 'SERVFAIL',
            answers: [],
            latencyMs: 1800,
            server,
            blocked: null,
            note: 'The server did not answer',
            dnssec: 'unknown',
          } satisfies LookupResult)
        }
        return json({ ...lookup(name, type, true), server })
      },
      'any',
    ],
    [
      'GET',
      '/tools/explain',
      (_request, _params, url) => {
        const domain = (url.searchParams.get('domain') ?? '')
          .trim()
          .toLowerCase()
          .replace(/\.$/, '')
        if (!isDomain(domain))
          return Promise.resolve(invalid([['/domain', 'Enter a domain name.']]))
        const group = url.searchParams.get('group') ?? 'default'
        return Promise.resolve(json(explain(domain, group)))
      },
      'any',
    ],
  ]

  function me(): UserState {
    const session = sessions.current()
    const name = session?.user.name ?? ''
    return (
      users.get(name) ?? addUser(name, session?.user.role ?? 'read_only', options.twoFactor(name))
    )
  }

  function adminCount() {
    return [...users.values()].filter((u) => u.role === 'admin').length
  }

  function publicUser(user: UserState): UserAccount {
    const { name, role, totpEnabled, createdAt, lastSignIn } = user
    return { name, role, totpEnabled, createdAt, lastSignIn }
  }

  function newRecoveryCodes(user: UserState): RecoveryCodes {
    user.recoveryCodesLeft = 10
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
    const pick = () => alphabet[Math.floor(Math.random() * alphabet.length)] ?? 'A'
    const code = () =>
      Array.from({ length: 8 }, pick)
        .join('')
        .replace(/^(.{4})/, '$1-')
    return { codes: Array.from({ length: 10 }, code) }
  }

  async function checkPassword(request: Request): Promise<Response | null> {
    const body = (await readObject(request)) ?? {}
    return typeof body.password !== 'string' || !body.password || body.password === 'wrong'
      ? invalid([['/password', 'Your password is wrong.']])
      : null
  }

  function remove(items: { id: string }[], id: string | undefined, missing: string) {
    const index = items.findIndex((item) => item.id === id)
    if (index < 0) return problem(404, missing)
    items.splice(index, 1)
    return noContent()
  }

  function parseRecord(
    body: Record<string, unknown>,
  ): { record: Omit<LocalRecord, 'id'> } | { errors: Errors } {
    const errors: Errors = []
    let name =
      typeof body.name === 'string' ? body.name.trim().toLowerCase().replace(/\.$/, '') : ''
    if (name && !name.includes('.')) name = `${name}.${localDomain}`
    if (!isDomain(name.replace(/^_/, '').replace(/\._/g, '.')))
      errors.push(['/name', 'Enter a name such as nas.'])
    const type = body.type
    const value = typeof body.value === 'string' ? body.value.trim() : ''
    const valid =
      (type === 'A' && isIpv4(value)) ||
      (type === 'AAAA' && isIpv6(value)) ||
      (type === 'CNAME' && isDomain(value)) ||
      (type === 'TXT' && value.length > 0 && value.length <= 255) ||
      (type === 'SRV' && /^\d{1,5} \d{1,5} \d{1,5} \S+$/.test(value)) ||
      (type === 'MX' && /^\d{1,5} \S+$/.test(value)) ||
      (type === 'PTR' && isDomain(value))
    if (!isRecordType(type)) {
      errors.push(['/type', 'Choose a record type.'])
    } else if (!valid) {
      const hint = {
        A: 'Enter an IPv4 address such as 192.168.1.30.',
        AAAA: 'Enter an IPv6 address such as fd00::30.',
        CNAME: 'Enter the name this one points to.',
        TXT: 'Enter 1 to 255 characters of text.',
        SRV: 'Enter priority, weight, port and target, such as 10 5 443 nas.home.arpa.',
        MX: 'Enter priority and mail server, such as 10 mail.home.arpa.',
        PTR: 'Enter the name of the device.',
      }[type]
      errors.push(['/value', hint])
    }
    const ttl = body.ttl ?? 300
    if (typeof ttl !== 'number' || !Number.isInteger(ttl) || ttl < 0 || ttl > 86_400) {
      errors.push(['/ttl', 'Use 0 to 86400 seconds.'])
    }
    if (errors.length) return { errors }
    return {
      record: {
        name,
        type: type as LocalRecord['type'],
        value,
        ttl: ttl as number,
        comment: text(body.comment, 200) ?? '',
      },
    }
  }

  function recordConflict(record: Omit<LocalRecord, 'id'>, ignoreId?: string): string | null {
    const same = records.filter((r) => r.name === record.name && r.id !== ignoreId)
    if (same.length && (record.type === 'CNAME' || same.some((r) => r.type === 'CNAME'))) {
      return 'A CNAME record can’t share its name with other records'
    }
    if (same.some((r) => r.type === record.type && r.value === record.value)) {
      return 'This record exists'
    }
    return null
  }

  function blockedBy(name: string, group: string): ExplainMatch[] {
    const matches: ExplainMatch[] = []
    for (const r of rules) {
      if (!r.enabled || !r.groups.includes(group)) continue
      const hit =
        r.match === 'exact'
          ? name === r.value
          : r.match === 'subtree'
            ? name === r.value || name.endsWith(`.${r.value}`)
            : safeTest(r.value, name)
      if (hit) {
        matches.push({
          source: 'rule',
          id: r.id,
          name: r.value,
          action: r.action,
          entry: r.value,
          groups: r.groups,
        })
      }
    }
    for (const b of BLOCKED) {
      if (b.qname !== name) continue
      const reason = b.reason
      if ('listId' in reason) {
        const list = lists.find((l) => l.id === reason.listId)
        if (list?.enabled && list.groups.includes(group)) {
          matches.push({
            source: 'list',
            id: list.id,
            name: list.name,
            action: list.kind,
            entry: `||${name}^`,
            groups: list.groups,
          })
        }
      }
    }
    return matches
  }

  function explain(domain: string, group: string): Explanation {
    const matches = blockedBy(domain, group)
    const verdict = matches.some((m) => m.action === 'allow')
      ? 'allowed'
      : matches.length
        ? 'blocked'
        : 'allowed'
    const why = matches.length ? verdict : 'not_listed'
    return { domain, verdict, why, matches }
  }

  function lookup(name: string, type: string, direct: boolean): LookupResult {
    const seed = hashName(name)
    const upstream = 'dns.quad9.net (DoT)'
    if (!direct) {
      if (SPECIAL.includes(name)) {
        return {
          rcode: 'NXDOMAIN',
          answers: [],
          latencyMs: 0,
          server: 'RuDDI',
          blocked: { kind: 'special' },
          note: null,
          dnssec: 'unknown',
        }
      }
      const verdict = explain(name, 'default')
      const block =
        verdict.verdict === 'blocked'
          ? verdict.matches.find((m) => m.action === 'block')
          : undefined
      if (block) {
        return {
          rcode: 'NOERROR',
          answers:
            type === 'A' || type === 'AAAA'
              ? [{ name, type, ttl: 2, data: type === 'A' ? '0.0.0.0' : '::' }]
              : [],
          latencyMs: 0,
          server: 'RuDDI',
          blocked:
            block.source === 'list'
              ? { kind: 'list', listId: block.id, listName: block.name }
              : {
                  kind:
                    rules.find((r) => r.id === block.id)?.match === 'regex' ? 'regex' : 'denylist',
                  rule: block.entry,
                },
          note: null,
          dnssec: 'unknown',
        }
      }
      const local = records.filter(
        (r) => r.name === name && (r.type === type || r.type === 'CNAME'),
      )
      if (local.length || name.endsWith(`.${localDomain}`)) {
        return {
          rcode: local.length ? 'NOERROR' : 'NXDOMAIN',
          answers: local.map((r) => ({ name, type: r.type, ttl: r.ttl, data: r.value })),
          latencyMs: 0,
          server: 'RuDDI (local zone)',
          blocked: null,
          note: null,
          dnssec: 'insecure',
        }
      }
    }
    if (name.endsWith('.invalid') || name.startsWith('nx')) {
      return {
        rcode: 'NXDOMAIN',
        answers: [],
        latencyMs: 18,
        server: upstream,
        blocked: null,
        note: null,
        dnssec: 'secure',
      }
    }
    const data =
      type === 'A'
        ? `93.184.${String(seed % 256)}.${String((seed * 7) % 256)}`
        : type === 'AAAA'
          ? `2001:db8:${(seed % 65_535).toString(16)}::${(seed % 255).toString(16)}`
          : type === 'MX'
            ? `10 mail.${name}`
            : type === 'TXT'
              ? 'v=spf1 -all'
              : type === 'CNAME'
                ? `edge.${name}`
                : name
    return {
      rcode: 'NOERROR',
      answers: [{ name, type, ttl: 300 + (seed % 3300), data }],
      latencyMs: direct ? 22 + (seed % 30) : seed % 3 === 0 ? 0 : 14 + (seed % 20),
      server: direct || seed % 3 !== 0 ? upstream : 'RuDDI (cache)',
      blocked: null,
      note: null,
      dnssec: seed % 2 ? 'secure' : 'insecure',
    }
  }

  return {
    get claimed() {
      return claimed
    },
    /** Marks the device as new again (demo's "try first-boot setup"). */
    resetSetup() {
      claimed = false
      users.clear()
    },
    totpOn(name: string): boolean {
      return users.get(name)?.totpEnabled ?? options.twoFactor(name)
    },
    recordSignIn(name: string) {
      const user = users.get(name)
      if (user) user.lastSignIn = iso()
    },
    roleOf(name: string): Role {
      return users.get(name)?.role ?? (name === 'viewer' ? 'read_only' : 'admin')
    },
    /** Routes that need no session. */
    async routeOpen(method: string, path: string, request: Request, url: URL) {
      const relative = path.slice(PREFIX.length)
      for (const [m, pattern, handler] of open) {
        const params = m === method ? matchPath(pattern, relative) : null
        if (params) return handler(request, params, url)
      }
      return null
    },
    /** Routes that need a session; CSRF was checked by the caller. */
    async route(method: string, path: string, request: Request, url: URL, session: Session) {
      const relative = path.slice(PREFIX.length)
      for (const [m, pattern, handler, access] of routes) {
        if (m !== method) continue
        const params = matchPath(pattern, relative)
        if (!params) continue
        const writes = method !== 'GET' || pattern === '/users' || pattern === '/tokens'
        if (access === 'admin' && writes && session.user.role !== 'admin') {
          return problem(403, 'Read-only role')
        }
        return handler(request, params, url)
      }
      return null
    },
  }
}

function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split('/')
  const have = path.split('/')
  if (want.length !== have.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < want.length; i += 1) {
    const w = want[i] ?? ''
    const h = have[i] ?? ''
    if (w.startsWith(':')) params[w.slice(1)] = decodeURIComponent(h)
    else if (w !== h) return null
  }
  return params
}

function listName(value: unknown, url: URL): string {
  const given = typeof value === 'string' ? value.trim().slice(0, 100) : ''
  return given ? given : url.hostname
}

function normaliseCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase()
}

function hashName(name: string): number {
  let hash = 7
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) % 65_521
  return hash
}

function hex(n: number): string {
  return (n % 256).toString(16).padStart(2, '0')
}

function safeTest(pattern: string, name: string): boolean {
  try {
    return new RegExp(pattern).test(name)
  } catch {
    return false
  }
}

function isRecordType(value: unknown): value is LocalRecord['type'] {
  return ['A', 'AAAA', 'CNAME', 'MX', 'PTR', 'TXT', 'SRV'].includes(value as string)
}

function isDomain(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 253 &&
    value.split('.').every((label) => /^[a-z0-9_]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  )
}

function isIpv4(value: string): boolean {
  const parts = value.split('.')
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)
}

function isIpv6(value: string): boolean {
  return /^[0-9a-f:]+$/i.test(value) && value.includes(':') && value.split('::').length <= 2
}

function isIp(value: string): boolean {
  return isIpv4(value) || isIpv6(value)
}

function isCidr(value: string): boolean {
  const [address = '', bits = ''] = value.split('/')
  const max = isIpv4(address) ? 32 : isIpv6(address) ? 128 : -1
  return /^\d{1,3}$/.test(bits) && Number(bits) <= max && max > 0
}

function parseListUrl(value: unknown): URL | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value.trim())
    const lan = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.(lan|home\.arpa|local)$/.test(
      url.hostname,
    )
    return url.protocol === 'https:' || (url.protocol === 'http:' && lan) ? url : null
  } catch {
    return null
  }
}
