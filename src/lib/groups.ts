// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Group } from '../api/types.ts'

/** Names for group ids, in the order the groups are listed. */
export function groupNames(ids: readonly string[], groups: readonly Group[] | undefined): string {
  if (!groups) return ids.join(', ')
  return groups
    .filter((g) => ids.includes(g.id))
    .map((g) => g.name)
    .join(', ')
}
