// SPDX-License-Identifier: AGPL-3.0-or-later
// Response helpers for the mock API.
import type { Problem } from '../api/types.ts'

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

export function noContent(): Response {
  return new Response(null, { status: 204 })
}

export function problem(
  status: number,
  title: string,
  headers: Record<string, string> = {},
  type?: string,
  detail?: string,
): Response {
  const body: Problem = { ...(type ? { type } : {}), title, status, ...(detail ? { detail } : {}) }
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/problem+json', ...headers },
  })
}

/** 400 with RFC 9457 field errors, as apid sends for invalid input. */
export function invalid(errors: readonly (readonly [pointer: string, detail: string])[]): Response {
  const body: Problem = {
    title: 'Invalid input',
    status: 400,
    detail: errors.map(([, detail]) => detail).join(' '),
    errors: errors.map(([pointer, detail]) => ({ pointer, detail })),
  }
  return new Response(JSON.stringify(body), {
    status: 400,
    headers: { 'Content-Type': 'application/problem+json' },
  })
}

/** Not secure: fine for a mock, and works where crypto.randomUUID needs HTTPS. */
export function randomToken(): string {
  return Math.random().toString(36).slice(2).padEnd(11, '0')
}

/** Reads a JSON object body, or null. */
export async function readObject(request: Request): Promise<Record<string, unknown> | null> {
  const body: unknown = await request.json().catch(() => null)
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null
}
