// SPDX-License-Identifier: AGPL-3.0-or-later
// A button that opens a small non-modal panel. Closes on Escape (returning focus to
// the button), on a click outside, and when the panel calls close().
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx.ts'
import { Button } from './ui.tsx'
import styles from './Popover.module.css'

export function Popover({
  button,
  buttonLabel,
  panelLabel,
  children,
  variant = 'default',
  disabled = false,
  align = 'end',
}: {
  button: ReactNode
  /** Accessible name when the button shows only an icon. */
  buttonLabel?: string
  panelLabel: string
  children: (close: () => void) => ReactNode
  variant?: 'default' | 'primary' | 'ghost' | 'plain'
  disabled?: boolean
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const triggerId = useId()

  const close = useCallback(
    (returnFocus = true) => {
      setOpen(false)
      if (returnFocus) document.getElementById(triggerId)?.focus()
    },
    [triggerId],
  )

  useEffect(() => {
    if (!open) return
    panel.current
      ?.querySelector<HTMLElement>('input, button, select, a[href], [tabindex="0"]')
      ?.focus()
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) close(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, close])

  return (
    <div className={styles.wrapper} ref={wrapper}>
      <Button
        id={triggerId}
        variant={variant}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={buttonLabel}
        disabled={disabled}
        onClick={() => {
          setOpen((value) => !value)
        }}
      >
        {button}
      </Button>
      <div
        id={panelId}
        ref={panel}
        role="dialog"
        aria-label={panelLabel}
        hidden={!open}
        className={cx(styles.panel, align === 'start' && styles.start)}
      >
        {open ? children(close) : null}
      </div>
    </div>
  )
}
