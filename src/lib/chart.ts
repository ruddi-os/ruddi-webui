// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rounds up to 1, 2, 2.5 or 5 times a power of ten, for clean axis ticks. */
export function niceMax(value: number): number {
  if (value <= 0) return 10
  const power = 10 ** Math.floor(Math.log10(value))
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= value) ?? 10
  return step * power
}
