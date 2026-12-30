// SPDX-License-Identifier: AGPL-3.0-or-later
// The device's own settings, power, factory reset and SSH in the mock. The steps
// that need your password again count wrong ones: five give 429 for a minute.
import type { Ssh, SshKey, SystemSettings, SystemSettingsChange } from '../api/types.ts'
import { invalid, json, noContent, problem, readObject } from './http.ts'

const WRONG_LIMIT = 5
const LOCKED_MS = 60_000
const KEY_TYPES = [
  'ssh-ed25519',
  'sk-ssh-ed25519@openssh.com',
  'ecdsa-sha2-nistp256',
  'ecdsa-sha2-nistp384',
  'ecdsa-sha2-nistp521',
  'sk-ecdsa-sha2-nistp256@openssh.com',
  'ssh-rsa',
]

export type PowerEvent = 'restart' | 'shutdown' | 'reset'

/** A steady made-up fingerprint for a key. */
function fingerprint(blob: string): string {
  let h = 0x811c9dc5
  let out = ''
  for (let round = 0; round < 8; round += 1) {
    for (const c of blob) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0
    h = Math.imul(h ^ round, 0x01000193) >>> 0
    out += h.toString(36).padStart(7, '0').slice(0, 5)
  }
  return `SHA256:${out.slice(0, 43)}`
}

export function createSystem(now: () => number, power: (event: PowerEvent) => void) {
  let settings: SystemSettings = {
    hostname: 'ruddi',
    statusLed: true,
    resetButtonGpio: 17,
    profile: 'auto',
  }
  let ssh: Ssh = { enabled: false, passwordLogin: false, keys: [] }
  let nextKey = 1
  let wrong = 0
  let lockedUntil = 0

  /** null when the password is right; otherwise the answer to give. */
  function password(body: Record<string, unknown> | null): Response | null {
    if (now() < lockedUntil) {
      const seconds = Math.ceil((lockedUntil - now()) / 1000)
      return problem(429, 'Too many wrong passwords', { 'Retry-After': String(seconds) })
    }
    const given = body?.password
    if (typeof given === 'string' && given && given !== 'wrong') {
      wrong = 0
      return null
    }
    if (typeof given === 'string' && given) wrong += 1
    if (wrong >= WRONG_LIMIT) {
      wrong = 0
      lockedUntil = now() + LOCKED_MS
    }
    return invalid([['/password', given ? 'Your password is wrong.' : 'Give your password.']])
  }

  async function changeSettings(request: Request): Promise<Response> {
    const body = (await readObject(request)) as Partial<
      Record<keyof SystemSettingsChange, unknown>
    > | null
    if (!body) return problem(400, 'Expected a JSON object')
    const errors: [string, string][] = []
    const name = body.hostname
    if (
      name !== undefined &&
      (typeof name !== 'string' || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name))
    ) {
      errors.push(['/hostname', 'Use letters a to z, digits and hyphens, not at the start or end.'])
    }
    const pin = body.resetButtonGpio
    if (
      pin !== undefined &&
      pin !== null &&
      (typeof pin !== 'number' || !Number.isInteger(pin) || pin < 2 || pin > 27)
    ) {
      errors.push(['/resetButtonGpio', 'Use a pin from 2 to 27.'])
    }
    if (body.statusLed !== undefined && typeof body.statusLed !== 'boolean') {
      errors.push(['/statusLed', 'Use true or false.'])
    }
    const profile = body.profile
    if (
      profile !== undefined &&
      profile !== 'auto' &&
      profile !== 'lite' &&
      profile !== 'standard'
    ) {
      errors.push(['/profile', 'Use auto, lite or standard.'])
    }
    if (errors.length) return invalid(errors)
    settings = {
      hostname: typeof name === 'string' ? name : settings.hostname,
      statusLed: typeof body.statusLed === 'boolean' ? body.statusLed : settings.statusLed,
      resetButtonGpio: pin === undefined ? settings.resetButtonGpio : (pin as number | null),
      profile:
        profile === 'auto' || profile === 'lite' || profile === 'standard'
          ? profile
          : settings.profile,
    }
    return json(settings)
  }

  async function changeSsh(request: Request): Promise<Response> {
    const body = await readObject(request)
    if (typeof body?.enabled !== 'boolean') return invalid([['/enabled', 'Use true or false.']])
    const asked = typeof body.passwordLogin === 'boolean' ? body.passwordLogin : ssh.passwordLogin
    const passwordLogin = body.enabled && asked
    if ((body.enabled && !ssh.enabled) || (passwordLogin && !ssh.passwordLogin)) {
      const refused = password(body)
      if (refused) return refused
    }
    if (body.enabled && !passwordLogin && !ssh.keys.length) {
      return problem(409, 'Add a key first, or allow passwords')
    }
    ssh = { ...ssh, enabled: body.enabled, passwordLogin }
    return json(ssh)
  }

  async function addKey(request: Request): Promise<Response> {
    const body = await readObject(request)
    const refused = password(body)
    if (refused) return refused
    const line = typeof body?.key === 'string' ? body.key.trim() : ''
    const [type = '', blob = '', ...rest] = line.split(/\s+/)
    if (line.startsWith('-----BEGIN') || type.includes('PRIVATE')) {
      return invalid([['/key', 'That is a private key. Give the public one, from the .pub file.']])
    }
    if (!KEY_TYPES.includes(type) || !/^[A-Za-z0-9+/]{40,}={0,2}$/.test(blob)) {
      return invalid([
        ['/key', 'Give one line of a .pub file, such as ssh-ed25519 AAAA… anna@laptop.'],
      ])
    }
    const print = fingerprint(blob)
    if (ssh.keys.some((k) => k.fingerprint === print)) {
      return problem(409, 'This key is here already')
    }
    const key: SshKey = {
      id: `k${String(nextKey++)}`,
      type,
      comment: rest.join(' '),
      fingerprint: print,
    }
    ssh = { ...ssh, keys: [...ssh.keys, key] }
    return json(key, 201)
  }

  function removeKey(id: string): Response {
    if (!ssh.keys.some((k) => k.id === id)) return problem(404, 'No such key')
    const keys = ssh.keys.filter((k) => k.id !== id)
    // The last key gone: only passwords could open SSH any more.
    ssh = { ...ssh, enabled: ssh.enabled && (keys.length > 0 || ssh.passwordLogin), keys }
    return noContent()
  }

  return {
    hostname: () => settings.hostname,
    profile: () => settings.profile,
    settings: () => settings,
    ssh: () => ssh,
    /** Checks the password given again; null when it is right. */
    password,
    restore(
      next: Partial<SystemSettings>,
      sshNext?: { enabled: boolean; passwordLogin: boolean; lines: string[] },
    ) {
      settings = { ...settings, ...next }
      if (sshNext) {
        const keys = sshNext.lines.flatMap((line): SshKey[] => {
          const [type = '', blob = '', ...rest] = line.split(/\s+/)
          return KEY_TYPES.includes(type)
            ? [
                {
                  id: `k${String(nextKey++)}`,
                  type,
                  comment: rest.join(' '),
                  fingerprint: fingerprint(blob),
                },
              ]
            : []
        })
        const { passwordLogin } = sshNext
        ssh = {
          enabled: passwordLogin || (sshNext.enabled && keys.length > 0),
          passwordLogin,
          keys,
        }
      }
    },
    async route(method: string, path: string, request: Request, admin: boolean) {
      if (!path.startsWith('/system/') && !path.startsWith('/ssh')) return null
      if (path === '/system/info') return null
      if (method !== 'GET' && !admin) return problem(403, 'Read-only role')
      switch (`${method} ${path}`) {
        case 'GET /system/settings':
          return json(settings)
        case 'PATCH /system/settings':
          return changeSettings(request)
        case 'POST /system/restart':
          power('restart')
          return new Response(null, { status: 202 })
        case 'POST /system/shutdown':
          power('shutdown')
          return new Response(null, { status: 202 })
        case 'POST /system/factory-reset': {
          const body = await readObject(request)
          const refused = password(body)
          if (refused) return refused
          settings = { ...settings, hostname: 'ruddi', profile: 'auto' }
          ssh = { enabled: false, passwordLogin: false, keys: [] }
          power('reset')
          return new Response(null, { status: 202 })
        }
        case 'GET /ssh':
          return json(ssh)
        case 'PATCH /ssh':
          return changeSsh(request)
        case 'POST /ssh/keys':
          return addKey(request)
      }
      const key = /^\/ssh\/keys\/([^/]+)$/.exec(path)
      if (key?.[1] && method === 'DELETE') return removeKey(decodeURIComponent(key[1]))
      return null
    },
  }
}
