// SPDX-License-Identifier: AGPL-3.0-or-later
import { useCallback, useMemo, useRef, useState } from 'react'

/**
 * State for an inline add or edit panel: which item is open ('new' for adding),
 * and focus goes back to the button that opened it when it closes.
 */
export function useEditor<T>() {
  const [editing, setEditing] = useState<T | 'new' | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const open = useCallback((item: T | 'new') => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEditing(item)
  }, [])
  const close = useCallback(() => {
    setEditing(null)
    const target = opener.current
    setTimeout(() => {
      if (target?.isConnected) target.focus()
    }, 0)
  }, [])
  /** Closes without moving focus, when what replaces the panel takes it. */
  const dismiss = useCallback(() => {
    setEditing(null)
  }, [])
  return useMemo(() => ({ editing, open, close, dismiss }), [editing, open, close, dismiss])
}
