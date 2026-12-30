// SPDX-License-Identifier: AGPL-3.0-or-later
// Turns API errors into text for forms.
import { isApiError } from '../api/client.ts'
import type { Messages } from '../i18n/types.ts'

/** Field messages from a 400 problem's `errors`, keyed by the top-level field name. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!isApiError(error, 400)) return {}
  const out: Record<string, string> = {}
  for (const item of error.problem?.errors ?? []) {
    const field = item.pointer.split('/')[1]
    if (field && item.detail && !(field in out)) out[field] = item.detail
  }
  return out
}

/** One line for the top of a form, or null when there is no error. */
export function formErrorText(error: unknown, t: Messages): string | null {
  if (!error) return null
  if (isApiError(error, 400)) {
    // A refusal that names no field says what is wrong in its own words.
    const problem = error.problem
    return problem?.errors?.length || !problem ? t.common.invalid : withDetail(problem)
  }
  if (isApiError(error, 409)) return error.problem ? withDetail(error.problem) : t.common.conflict
  if (isApiError(error, 403)) return t.common.forbidden
  if (isApiError(error, 429)) return t.common.tooMany(error.retryAfter)
  if (isApiError(error, 0)) return t.common.networkError
  return t.common.error
}

/** "Title. Detail." from a problem; the detail often says what to do. */
function withDetail(problem: { title: string; detail?: string }): string {
  if (!problem.detail) return problem.title
  const title = /[.!?]$/.test(problem.title) ? problem.title : `${problem.title}.`
  return `${title} ${problem.detail}`
}

/** Field errors at /servers/N from a refused upstream change, by N. */
export function serverErrors(error: unknown): Record<number, string> {
  if (!isApiError(error, 400)) return {}
  const out: Record<number, string> = {}
  for (const item of error.problem?.errors ?? []) {
    const match = /^\/servers\/(\d+)$/.exec(item.pointer)
    if (match && item.detail) out[Number(match[1])] ??= item.detail
  }
  return out
}
