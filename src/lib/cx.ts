// SPDX-License-Identifier: AGPL-3.0-or-later
/** Joins class names, skipping falsy values. */
export const cx = (...names: (string | false | null | undefined)[]): string =>
  names.filter(Boolean).join(' ')
