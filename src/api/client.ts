// SPDX-License-Identifier: AGPL-3.0-or-later
// Typed HTTP client for the RuDDI API (apid). Types come from the pinned
// openapi/openapi.json via scripts/api-gen.mjs.
import createClient, { type Middleware } from 'openapi-fetch'
import type { paths } from './schema.gen.ts'
import type { Problem } from './types.ts'

/** An error response from the API, or a network failure (status 0). */
export class ApiError extends Error {
  readonly status: number
  readonly problem: Problem | null
  /** Seconds from the Retry-After header: when to ask again. */
  readonly retryAfter: number | null

  constructor(status: number, problem: Problem | null, message?: string, retryAfter?: number) {
    super(message ?? problem?.title ?? `HTTP ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.problem = problem
    this.retryAfter = retryAfter ?? null
  }
}

export function isApiError(error: unknown, status?: number): error is ApiError {
  return error instanceof ApiError && (status === undefined || error.status === status)
}

// The transport is swappable so the demo build and tests can answer requests with the
// in-browser mock (src/mock) instead of the network.
type Transport = (request: Request) => Promise<Response>
// The time limit ends requests that a restarting device never answers.
const REQUEST_LIMIT_MS = 30_000
// The file for support can take two minutes on a Pi 1; the device itself gives up
// after two and a half.
const LONG_LIMITS_MS: Record<string, number> = { '/api/v1/diagnostics/bundle': 180_000 }
const limitFor = (url: string) => LONG_LIMITS_MS[new URL(url).pathname] ?? REQUEST_LIMIT_MS

/**
 * A signal that aborts after `ms`, or when `signal` does. A device that has moved
 * to another address drops packets, so a request there fails only by time.
 */
export function within(ms: number, signal?: AbortSignal | null): AbortSignal {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort(new DOMException('The device did not answer in time', 'TimeoutError'))
  }, ms)
  const follow = () => {
    clearTimeout(timer)
    controller.abort(signal?.reason)
  }
  if (signal?.aborted) follow()
  else signal?.addEventListener('abort', follow, { once: true })
  return controller.signal
}

let transport: Transport = (request) =>
  globalThis.fetch(request, { signal: within(limitFor(request.url), request.signal) })
export function setTransport(next: Transport): void {
  transport = next
}

// The CSRF token comes from the session and goes on every state-changing request.
// It lives in memory only.
let csrfToken: string | null = null
export function setCsrfToken(token: string | null): void {
  csrfToken = token
}

const csrf: Middleware = {
  onRequest({ request }) {
    if (request.method !== 'GET' && request.method !== 'HEAD' && csrfToken) {
      request.headers.set('X-CSRF-Token', csrfToken)
    }
    return request
  },
}

export const api = createClient<paths>({
  baseUrl: globalThis.location.origin,
  credentials: 'same-origin',
  headers: { Accept: 'application/json' },
  fetch: async (request) => {
    try {
      return await transport(request)
    } catch (cause) {
      throw new ApiError(0, null, cause instanceof Error ? cause.message : 'Network error')
    }
  },
})
api.use(csrf)

interface FetchResult<T> {
  data?: T
  error?: unknown
  response: Response
}

/** Returns the response body or throws an ApiError carrying the RFC 9457 problem. */
export async function unwrap<T>(pending: Promise<FetchResult<T>>): Promise<T> {
  const { data, error, response } = await pending
  if (!response.ok || error !== undefined) {
    throw new ApiError(
      response.status,
      toProblem(error, response.status),
      undefined,
      retryAfterSeconds(response.headers.get('Retry-After')),
    )
  }
  return data as T
}

/** A downloaded file: its text and the name the device gave it. */
export async function unwrapFile(
  pending: Promise<FetchResult<string>>,
  fallback: string,
): Promise<{ text: string; filename: string }> {
  const result = await pending
  const text = await unwrap(Promise.resolve(result))
  const disposition = result.response.headers.get('Content-Disposition') ?? ''
  const filename = /filename="?([^";/\\]+)"?/.exec(disposition)?.[1] ?? fallback
  return { text, filename }
}

/** Retry-After in seconds; the API sends seconds, never a date. */
function retryAfterSeconds(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value.trim())) return undefined
  return Number(value)
}

function toProblem(error: unknown, status: number): Problem | null {
  if (error && typeof error === 'object' && 'title' in error && typeof error.title === 'string') {
    return { ...(error as Problem), status }
  }
  return null
}
