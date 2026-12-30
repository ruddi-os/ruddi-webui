// SPDX-License-Identifier: AGPL-3.0-or-later
// Small building blocks shared by every page.
import type { ComponentPropsWithRef, ReactNode } from 'react'
import { useId } from 'react'
import { useI18n } from '../i18n/context.ts'
import { isApiError } from '../api/client.ts'
import { Icon, type IconName } from './Icon.tsx'
import { cx } from '../lib/cx.ts'
import styles from './ui.module.css'

export function Button({
  variant = 'default',
  size = 'medium',
  className,
  type = 'button',
  ...props
}: ComponentPropsWithRef<'button'> & {
  variant?: 'default' | 'primary' | 'ghost' | 'plain' | 'danger'
  size?: 'medium' | 'small'
}) {
  return (
    <button
      type={type}
      className={cx(
        styles.button,
        variant === 'primary' && styles.primary,
        variant === 'ghost' && styles.ghost,
        variant === 'plain' && styles.plain,
        variant === 'danger' && styles.danger,
        size === 'small' && styles.small,
        className,
      )}
      {...props}
    />
  )
}

export function Card({
  title,
  actions,
  children,
  flush = false,
  className,
  headingLevel = 2,
}: {
  title?: ReactNode
  actions?: ReactNode
  children: ReactNode
  /** No body padding, for tables that run to the card's edges. */
  flush?: boolean
  className?: string
  headingLevel?: 2 | 3
}) {
  const id = useId()
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <section className={cx(styles.card, className)} aria-labelledby={title ? id : undefined}>
      {title || actions ? (
        <header className={styles.cardHeader}>
          {title ? (
            <Heading id={id} className={styles.cardTitle}>
              {title}
            </Heading>
          ) : (
            <span />
          )}
          {actions}
        </header>
      ) : null}
      <div className={flush ? styles.flush : styles.cardBody}>{children}</div>
    </section>
  )
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
}) {
  return (
    <header className={styles.pageHeader}>
      <div>
        <h1 className={styles.pageTitle}>{title}</h1>
        {subtitle ? <p className={styles.pageSubtitle}>{subtitle}</p> : null}
      </div>
      {actions}
    </header>
  )
}

export type Tone = 'good' | 'warning' | 'critical' | 'blocked' | 'patina' | 'neutral'

const toneIcon: Record<Tone, IconName | 'dot'> = {
  good: 'check',
  warning: 'warning',
  critical: 'error',
  blocked: 'dot',
  patina: 'dot',
  neutral: 'dot',
}

/** A status label. The icon or dot carries the colour; meaning never rests on colour alone. */
export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const icon = toneIcon[tone]
  return (
    <span className={cx(styles.badge, styles[`tone-${tone}`])}>
      {icon === 'dot' ? (
        <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" focusable="false">
          <circle cx="4" cy="4" r="4" fill="currentColor" />
        </svg>
      ) : (
        <Icon name={icon} size={14} />
      )}
      {children}
    </span>
  )
}

export function StatTile({
  label,
  value,
  note,
  hero = false,
}: {
  label: string
  value: string
  note?: string
  hero?: boolean
}) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={cx(styles.statValue, hero && styles.statHero)}>{value}</span>
      {note ? <span className={styles.statNote}>{note}</span> : null}
    </div>
  )
}

export function Facts({ items }: { items: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className={styles.facts}>
      {items.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Loading({ label }: { label?: string }) {
  const { t } = useI18n()
  return (
    <div className={styles.state} role="status">
      <span className={styles.stateRow}>
        <span className={styles.spinner} aria-hidden="true" />
        {label ?? t.common.loading}
      </span>
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n()
  const message = isApiError(error, 0)
    ? t.common.networkError
    : isApiError(error, 403)
      ? t.common.forbidden
      : t.common.error
  return (
    <div className={styles.state} role="alert">
      <span className={styles.stateRow}>
        <Icon name="error" className={styles.errorIcon} />
        {message}
      </span>
      {onRetry ? (
        <Button size="small" onClick={onRetry}>
          {t.common.retry}
        </Button>
      ) : null}
    </div>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className={styles.state}>{children}</div>
}

export function Field({
  label,
  hint,
  children,
  htmlFor,
}: {
  label: string
  hint?: string
  htmlFor: string
  children: ReactNode
}) {
  return (
    <div className={styles.field}>
      <label className={styles.fieldLabel} htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? <span className={styles.fieldHint}>{hint}</span> : null}
    </div>
  )
}
