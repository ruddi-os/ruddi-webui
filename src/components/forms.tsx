// SPDX-License-Identifier: AGPL-3.0-or-later
// Pieces for the editing pages: an edit panel, field errors, switches, a two-step
// remove button, a group picker, a copy button and section tabs.
import { useId, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import type { Group } from '../api/types.ts'
import { useI18n } from '../i18n/context.ts'
import { cx } from '../lib/cx.ts'
import { formErrorText } from '../lib/errors.ts'
import { Button, Card } from './ui.tsx'
import styles from './forms.module.css'

// Stable, so React calls it once: focus moves to the element when it appears.
function focusOnMount(element: HTMLElement | null) {
  element?.focus()
}

/** A card with a form for adding or editing one item. */
export function EditPanel({
  title,
  error,
  pending,
  onSubmit,
  onCancel,
  submitLabel,
  children,
}: {
  title: string
  error: unknown
  pending: boolean
  onSubmit: () => void
  onCancel: () => void
  submitLabel?: string
  children: ReactNode
}) {
  const { t } = useI18n()
  const titleId = useId()
  const errorId = useId()
  const message = formErrorText(error, t)
  return (
    <Card>
      <form
        className={styles.panel}
        aria-labelledby={titleId}
        aria-describedby={message ? errorId : undefined}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
      >
        <h2 id={titleId} className={styles.panelTitle} tabIndex={-1} ref={focusOnMount}>
          {title}
        </h2>
        <div className={styles.panelFields}>{children}</div>
        {message ? (
          <p id={errorId} className={styles.formError} role="alert">
            {message}
          </p>
        ) : null}
        <div className={styles.panelActions}>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? t.common.saving : (submitLabel ?? t.common.save)}
          </Button>
          <Button onClick={onCancel}>{t.common.cancel}</Button>
        </div>
      </form>
    </Card>
  )
}

/** A label, the control, a hint and a field error, wired up for screen readers. */
export function FormField({
  label,
  hint,
  error,
  optional = false,
  children,
}: {
  label: string
  hint?: string
  error?: string
  optional?: boolean
  children: (props: {
    id: string
    'aria-describedby': string | undefined
    'aria-invalid': boolean | undefined
  }) => ReactNode
}) {
  const { t } = useI18n()
  const id = useId()
  const hintId = useId()
  const errorId = useId()
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ')
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {optional ? <span className={styles.optional}> ({t.common.optional})</span> : null}
      </label>
      {children({
        id,
        'aria-describedby': describedBy || undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {hint ? (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className={styles.fieldError}>
          {error}
        </span>
      ) : null}
    </div>
  )
}

/** An on/off switch. Its label says what it turns on. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cx(styles.switch, checked && styles.switchOn)}
      disabled={disabled}
      onClick={() => {
        onChange(!checked)
      }}
    >
      <span className={styles.switchThumb} aria-hidden="true" />
    </button>
  )
}

/** A button that asks once more, in place, before it acts. */
export function ConfirmButton({
  label,
  accessibleLabel,
  question,
  confirmLabel,
  onConfirm,
  pending,
  disabled,
  size = 'medium',
  variant = 'primary',
  confirmVariant = 'primary',
}: {
  label: string
  /** Names the item too, where the label alone would repeat on the page. */
  accessibleLabel?: string
  question: string
  confirmLabel: string
  onConfirm: () => void
  pending: boolean
  disabled?: boolean
  size?: 'medium' | 'small'
  variant?: 'primary' | 'ghost'
  confirmVariant?: 'primary' | 'danger'
}) {
  const { t } = useI18n()
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <Button
        size={size}
        variant={variant}
        disabled={disabled}
        aria-label={accessibleLabel}
        onClick={() => {
          setAsking(true)
        }}
      >
        {label}
      </Button>
    )
  }
  return (
    <span className={styles.confirm} role="group" aria-label={question}>
      <span className={styles.confirmText}>{question}</span>
      <Button
        ref={focusOnMount}
        size={size}
        variant={confirmVariant}
        disabled={pending}
        onClick={onConfirm}
      >
        {confirmLabel}
      </Button>
      <Button
        size={size}
        onClick={() => {
          setAsking(false)
        }}
      >
        {t.common.cancel}
      </Button>
    </span>
  )
}

/** Remove button that asks once more, in place, before it acts. */
export function RemoveButton({
  name,
  ...props
}: {
  name: string
  onConfirm: () => void
  pending: boolean
  disabled?: boolean
}) {
  const { t } = useI18n()
  return (
    <ConfirmButton
      {...props}
      label={t.common.remove}
      accessibleLabel={`${t.common.remove} ${name}`}
      question={t.common.confirmRemove(name)}
      confirmLabel={t.common.removeYes}
      size="small"
      variant="ghost"
      confirmVariant="danger"
    />
  )
}

/** Checkboxes for choosing groups. */
export function GroupPicker({
  groups,
  value,
  onChange,
  error,
  legend,
  hint,
}: {
  groups: readonly Group[]
  value: readonly string[]
  onChange: (value: string[]) => void
  error?: string
  legend?: string
  hint?: string
}) {
  const { t } = useI18n()
  const errorId = useId()
  const hintId = useId()
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ')
  return (
    <fieldset
      className={styles.groups}
      aria-describedby={describedBy || undefined}
      aria-invalid={error ? true : undefined}
    >
      <legend className={styles.label}>{legend ?? t.common.groups}</legend>
      <div className={styles.groupOptions}>
        {groups.map((group) => (
          <label key={group.id} className={styles.check}>
            <input
              type="checkbox"
              checked={value.includes(group.id)}
              onChange={(event) => {
                onChange(
                  event.target.checked
                    ? [...value, group.id]
                    : value.filter((id) => id !== group.id),
                )
              }}
            />
            {group.name}
          </label>
        ))}
      </div>
      {hint ? (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className={styles.fieldError}>
          {error}
        </span>
      ) : null}
    </fieldset>
  )
}

/** Copies text and says so. Falls back to selecting nothing if the browser refuses. */
export function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  return (
    <Button
      size="small"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(
          () => {
            setCopied(true)
            setTimeout(() => {
              setCopied(false)
            }, 2000)
          },
          () => undefined,
        )
      }}
    >
      <span aria-live="polite">{copied ? t.common.copied : (label ?? t.common.copy)}</span>
    </Button>
  )
}

/** The error of a row action (remove, switch), or nothing. */
export function ActionError({ error }: { error: unknown }) {
  const { t } = useI18n()
  const message = formErrorText(error, t)
  return message ? (
    <p className={cx(styles.formError, styles.actionError)} role="alert">
      {message}
    </p>
  ) : null
}

/** Buttons at the end of a table row. */
export function RowActions({ children }: { children: ReactNode }) {
  return <span className={styles.rowActions}>{children}</span>
}

/** Says why the page has no editing controls. */
export function ReadOnlyNote() {
  const { t } = useI18n()
  return <p className={styles.readOnly}>{t.common.readOnly}</p>
}

/** Section links that look like tabs. Each section has its own URL. */
export function SectionTabs({
  label,
  items,
}: {
  label: string
  items: readonly { label: string; to: string; search: Record<string, string>; active: boolean }[]
}) {
  return (
    <nav aria-label={label} className={styles.tabs}>
      {items.map((item) => (
        <Link
          key={item.label}
          to={item.to}
          search={item.search}
          className={cx(styles.tab, item.active && styles.tabActive)}
          aria-current={item.active ? 'page' : undefined}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  )
}
