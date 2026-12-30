// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, api, setCsrfToken, setTransport, unwrap } from './client.ts'

describe('API client', () => {
  afterEach(() => {
    setCsrfToken(null)
  })

  it('adds the CSRF token to state-changing requests only', async () => {
    const seen: Request[] = []
    setTransport((request) => {
      seen.push(request)
      return Promise.resolve(
        new Response(JSON.stringify({ state: 'enabled', pausedUntil: null }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    })
    setCsrfToken('token-1')
    await api.GET('/api/v1/blocking')
    await api.PUT('/api/v1/blocking', { body: { state: 'enabled' } })
    expect(seen[0]?.headers.get('X-CSRF-Token')).toBeNull()
    expect(seen[1]?.headers.get('X-CSRF-Token')).toBe('token-1')
    expect(seen[1]?.credentials).toBe('same-origin')
  })

  it('turns problem responses into ApiError', async () => {
    setTransport(() =>
      Promise.resolve(
        new Response(JSON.stringify({ title: 'Read-only role', status: 403 }), {
          status: 403,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      ),
    )
    const error = await unwrap(api.GET('/api/v1/blocking')).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 403, message: 'Read-only role' })
  })

  it('reports network failures as status 0', async () => {
    setTransport(() => Promise.reject(new TypeError('Failed to fetch')))
    const error = await unwrap(api.GET('/api/v1/blocking')).catch((e: unknown) => e)
    expect(error).toMatchObject({ status: 0 })
  })
})
