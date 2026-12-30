// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from 'react'

/** The time, renewed every `intervalMs` while it is not null (for countdowns). */
export function useNow(intervalMs: number | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (intervalMs === null) return
    const id = setInterval(() => {
      setNow(Date.now())
    }, intervalMs)
    return () => {
      clearInterval(id)
    }
  }, [intervalMs])
  return now
}
