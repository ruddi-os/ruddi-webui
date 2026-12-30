// SPDX-License-Identifier: AGPL-3.0-or-later
import type { BlockReason } from '../api/types.ts'
import type { Messages } from '../i18n/types.ts'

/** One line on why a query was blocked. */
export function blockReasonText(r: BlockReason, t: Messages): string {
  switch (r.kind) {
    case 'list':
      return t.queries.reasons.list(r.listName ?? r.listId ?? '?')
    case 'regex':
      return t.queries.reasons.regex(r.rule ?? '?')
    case 'cname':
      return t.queries.reasons.cname(r.cnameTarget ?? '?')
    case 'denylist':
      return t.queries.reasons.denylist
    case 'special':
      return t.queries.reasons.special
    case 'rate_limit':
      return t.queries.reasons.rate_limit
    case 'rebinding':
      return t.queries.reasons.rebinding
    case 'allowlist':
      return t.queries.reasons.allowlist
  }
}
