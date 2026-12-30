// SPDX-License-Identifier: AGPL-3.0-or-later
// The mock must keep the server rules the UI relies on, or the UI could pass its
// tests against behaviour the real apid will never have.
import { describe, expect, it } from 'vitest'
import { CLOCK_UNSYNCED, LOGIN_CHALLENGE_EXPIRED } from '../api/problems.ts'
import type { BlockingStatus, Problem, QueryLogPage, Session, TotpChallenge } from '../api/types.ts'
import { createMockApi } from './handler.ts'

const BASE = 'http://ruddi.test/api/v1'
const NOW = Date.parse('2026-12-20T18:00:00Z')

function call(api: ReturnType<typeof createMockApi>, path: string, init: RequestInit = {}) {
  return api.handle(new Request(BASE + path, init)) as Promise<Response>
}

function post(api: ReturnType<typeof createMockApi>, path: string, body: unknown) {
  return call(api, path, { method: 'POST', body: JSON.stringify(body) })
}

async function startLogin(api: ReturnType<typeof createMockApi>, username = 'admin') {
  const response = await post(api, '/auth/login', { username, password: 'secret' })
  expect(response.status).toBe(202)
  return ((await response.json()) as TotpChallenge).challenge
}

/** Signs in through both steps, or one for an account without two-factor sign-in. */
async function signIn(api: ReturnType<typeof createMockApi>, username = 'admin') {
  const first = await post(api, '/auth/login', { username, password: 'secret' })
  if (first.status === 200) return (await first.json()) as Session
  const { challenge } = (await first.json()) as TotpChallenge
  const second = await post(api, '/auth/login/totp', { challenge, code: '123456' })
  expect(second.status).toBe(200)
  return (await second.json()) as Session
}

describe('mock API', () => {
  it('ignores non-API requests', async () => {
    const api = createMockApi()
    expect(await api.handle(new Request('http://ruddi.test/index.html'))).toBeNull()
  })

  it('makes one file for support at a time, for admins only', async () => {
    const api = createMockApi({ signedIn: true, bundleMs: 20 })
    const [first, second] = await Promise.all([
      call(api, '/diagnostics/bundle'),
      call(api, '/diagnostics/bundle'),
    ])
    expect(first.status).toBe(200)
    expect(first.headers.get('Content-Disposition')).toMatch(/filename="ruddi-support-ruddi-/)
    expect(second.status).toBe(409)
    expect((await call(api, '/diagnostics/bundle')).status).toBe(200)
    const viewer = createMockApi({ signedInAs: 'viewer' })
    expect((await call(viewer, '/diagnostics/bundle')).status).toBe(403)
  })

  it('needs a session', async () => {
    const api = createMockApi()
    const response = await call(api, '/stats/summary')
    expect(response.status).toBe(401)
    expect(response.headers.get('Content-Type')).toBe('application/problem+json')
  })

  it('rejects a wrong password and rate limits repeated failures', async () => {
    const api = createMockApi()
    const attempt = () =>
      call(api, '/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'admin', password: 'wrong' }),
      })
    for (let i = 0; i < 5; i += 1) expect((await attempt()).status).toBe(401)
    expect((await attempt()).status).toBe(429)
  })

  it('asks for a two-factor code after the password, without a session yet', async () => {
    const api = createMockApi()
    const challenge = await startLogin(api)
    expect((await call(api, '/auth/session')).status).toBe(401)

    const wrong = await post(api, '/auth/login/totp', { challenge, code: '000000' })
    expect(wrong.status).toBe(401)
    expect(((await wrong.json()) as Problem).type).toBeUndefined()

    const right = await post(api, '/auth/login/totp', { challenge, code: '123456' })
    expect(right.status).toBe(200)
    expect(((await right.json()) as Session).user).toEqual({ name: 'admin', role: 'admin' })
    expect((await call(api, '/auth/session')).status).toBe(200)
  })

  it('signs in accounts without two-factor sign-in in one step', async () => {
    const api = createMockApi()
    const response = await post(api, '/auth/login', { username: 'viewer', password: 'secret' })
    expect(response.status).toBe(200)
  })

  it('accepts each recovery code once', async () => {
    const api = createMockApi()
    const first = await startLogin(api)
    const ok = await post(api, '/auth/login/totp', { challenge: first, recoveryCode: 'abcd-2345' })
    expect(ok.status).toBe(200)

    const second = await startLogin(api)
    const reused = await post(api, '/auth/login/totp', {
      challenge: second,
      recoveryCode: 'ABCD2345',
    })
    expect(reused.status).toBe(401)
  })

  it('says when app codes fail because the device clock is not set', async () => {
    const api = createMockApi({ clockUnsynced: true })
    const challenge = await startLogin(api)
    const app = await post(api, '/auth/login/totp', { challenge, code: '123456' })
    expect(app.status).toBe(401)
    expect(((await app.json()) as Problem).type).toBe(CLOCK_UNSYNCED)

    const recovery = await post(api, '/auth/login/totp', { challenge, recoveryCode: 'WXYZ-6789' })
    expect(recovery.status).toBe(200)
  })

  it('uses a challenge once', async () => {
    const api = createMockApi()
    const challenge = await startLogin(api)
    await post(api, '/auth/login/totp', { challenge, code: '123456' })
    const again = await post(api, '/auth/login/totp', { challenge, code: '123456' })
    expect(again.status).toBe(401)
    expect(((await again.json()) as Problem).type).toBe(LOGIN_CHALLENGE_EXPIRED)
  })

  it('stops code guessing and ends a challenge after five minutes', async () => {
    let clock = NOW
    const api = createMockApi({ now: () => clock })
    const guessed = await startLogin(api)
    for (let i = 0; i < 5; i += 1) {
      expect(
        (await post(api, '/auth/login/totp', { challenge: guessed, code: '000000' })).status,
      ).toBe(401)
    }
    // Five wrong codes also reach the login rate limit.
    expect(
      (await post(api, '/auth/login/totp', { challenge: guessed, code: '123456' })).status,
    ).toBe(429)

    const slowApi = createMockApi({ now: () => clock })
    const slow = await startLogin(slowApi)
    clock += 5 * 60_000
    const late = await post(slowApi, '/auth/login/totp', { challenge: slow, code: '123456' })
    expect(((await late.json()) as Problem).type).toBe(LOGIN_CHALLENGE_EXPIRED)
  })

  it('requires the CSRF token on state-changing requests', async () => {
    const api = createMockApi({ now: () => NOW })
    const session = await signIn(api)
    const body = JSON.stringify({ state: 'paused', durationSeconds: 300 })

    const without = await call(api, '/blocking', { method: 'PUT', body })
    expect(without.status).toBe(403)

    const withToken = await call(api, '/blocking', {
      method: 'PUT',
      body,
      headers: { 'X-CSRF-Token': session.csrfToken },
    })
    expect(withToken.status).toBe(200)
    const status = (await withToken.json()) as BlockingStatus
    expect(status).toEqual({
      state: 'paused',
      pausedUntil: '2026-12-20T18:05:00.000Z',
      pausedGroups: [],
    })
  })

  it('validates the pause duration', async () => {
    const api = createMockApi()
    const session = await signIn(api)
    const response = await call(api, '/blocking', {
      method: 'PUT',
      body: JSON.stringify({ state: 'paused', durationSeconds: 999_999 }),
      headers: { 'X-CSRF-Token': session.csrfToken },
    })
    expect(response.status).toBe(400)
  })

  it('refuses changes from the read-only role', async () => {
    const api = createMockApi()
    const session = await signIn(api, 'viewer')
    expect(session.user.role).toBe('read_only')
    const response = await call(api, '/blocking', {
      method: 'PUT',
      body: JSON.stringify({ state: 'paused' }),
      headers: { 'X-CSRF-Token': session.csrfToken },
    })
    expect(response.status).toBe(403)
  })

  it('pages the query log with a keyset cursor and applies filters', async () => {
    const api = createMockApi({ signedIn: true, now: () => NOW })
    const first = (await (await call(api, '/queries?limit=50')).json()) as QueryLogPage
    expect(first.items).toHaveLength(50)
    expect(first.nextCursor).not.toBeNull()

    const second = (await (
      await call(api, `/queries?limit=50&cursor=${first.nextCursor ?? ''}`)
    ).json()) as QueryLogPage
    const firstIds = new Set(first.items.map((e) => e.id))
    expect(second.items.every((e) => !firstIds.has(e.id))).toBe(true)
    expect((second.items[0]?.id ?? '') < (first.items.at(-1)?.id ?? '')).toBe(true)

    const blocked = (await (await call(api, '/queries?status=blocked')).json()) as QueryLogPage
    expect(blocked.items.length).toBeGreaterThan(0)
    expect(blocked.items.every((e) => e.status === 'blocked' && e.reason !== null)).toBe(true)
  })

  it('answers unknown API paths with 404', async () => {
    const api = createMockApi({ signedIn: true })
    expect((await call(api, '/nope')).status).toBe(404)
  })
})
