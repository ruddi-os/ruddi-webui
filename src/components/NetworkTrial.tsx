// SPDX-License-Identifier: AGPL-3.0-or-later
// Shown on every page while new network settings are on trial. The device undoes
// them unless they are kept over a connection that uses them. A change made in this
// tab is kept by itself as soon as the device answers over it; elsewhere, such as
// after signing in at the new address, the owner keeps it with a button.
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { isApiError } from '../api/client.ts'
import { confirmNetwork, keys, networkQuery } from '../api/queries.ts'
import type { Network } from '../api/types.ts'
import { useI18n } from '../i18n/context.ts'
import { cx } from '../lib/cx.ts'
import { countdown, siteAt } from '../lib/net.ts'
import { leaving, newAddresses, settingsOf } from '../lib/trial.ts'
import { useNow } from '../lib/useNow.ts'
import { ActionError } from './forms.tsx'
import { Button } from './ui.tsx'
import styles from './NetworkTrial.module.css'

/** The device uses new settings one to two seconds after it answers. */
const FIRST_TRY_MS = 1000
/** While the device can't be reached, as it switches over. */
const RETRY_MS = 3000
const TRIAL_SECONDS = 120
const KEPT_NOTICE_MS = 10_000
/** After the time is up: long enough for the old settings to come back and answer. */
const SETTLE_MS = 10_000

export function NetworkTrial({ canConfirm }: { canConfirm: boolean }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const titleId = useId()
  const network = useQuery(networkQuery)
  const n = network.data
  const pending = n?.pending ?? null
  const deadline = pending ? network.dataUpdatedAt + pending.remainingSeconds * 1000 : null
  const now = useNow(pending ? 1000 : null)

  const changes = useMutationState({
    filters: { mutationKey: keys.networkChange, status: 'success' },
    select: (mutation) => mutation.state.submittedAt,
  })
  const changedHere =
    deadline !== null && changes.some((at) => at >= deadline - (TRIAL_SECONDS + 10) * 1000)

  const host = globalThis.location.hostname
  // The settings before the change, as long as this page saw them.
  const [settled, setSettled] = useState<Network | null>(null)
  if (n && !pending && n !== settled) setSettled(n)
  const [trial, setTrial] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<'kept' | 'reverted' | null>(null)
  const [moved, setMoved] = useState(false)
  const [asked, setAsked] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const notice = useRef<HTMLElement>(null)

  // Follow the trial as the answers come in.
  if (n && pending && trial === null) {
    setTrial(settingsOf(n))
    setOutcome(null)
  }
  if (n && !pending && trial !== null) {
    setTrial(null)
    setMoved(false)
    setAsked(false)
    setError(null)
    // Kept somewhere else, or the settings from before are back.
    setOutcome(outcome === 'kept' || settingsOf(n) === trial ? 'kept' : 'reverted')
  }

  /** One try. Returns when to try again, or null. */
  const keep = useCallback(async (): Promise<number | null> => {
    try {
      await confirmNetwork()
      setOutcome('kept')
      setError(null)
      await queryClient.invalidateQueries({ queryKey: keys.network })
      return null
    } catch (e) {
      if (isApiError(e, 409) && e.retryAfter !== null) return e.retryAfter * 1000
      if (isApiError(e, 409)) {
        // This page uses an address that the new settings don't have.
        setMoved(true)
        void queryClient.invalidateQueries({ queryKey: keys.network })
        return null
      }
      if (isApiError(e, 0)) return RETRY_MS
      setError(e)
      return null
    }
  }, [queryClient])

  const keeping = pending !== null && canConfirm && !moved && !error && (changedHere || asked)
  useEffect(() => {
    if (!keeping) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const attempt = async () => {
      const next = await keep()
      if (!stopped && next !== null) timer = setTimeout(() => void attempt(), next)
    }
    timer = setTimeout(() => void attempt(), asked ? 0 : FIRST_TRY_MS)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [keeping, asked, keep])

  // After a change made here, the notice takes over from the closed form.
  const onTrial = trial !== null
  useEffect(() => {
    if (onTrial && changedHere) notice.current?.focus()
  }, [onTrial, changedHere])

  useEffect(() => {
    if (outcome === 'reverted') void queryClient.invalidateQueries({ queryKey: keys.diagnostics })
    if (outcome !== 'kept') return
    const timer = setTimeout(() => {
      setOutcome(null)
    }, KEPT_NOTICE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [outcome, queryClient])

  if (n && pending && deadline !== null) {
    const left = Math.min(pending.remainingSeconds, (deadline - now) / 1000)
    const over = left <= 0
    // Past the time without an answer: the old settings would answer here by now.
    const gone = over && now - deadline > SETTLE_MS
    const predicted = changedHere && settled ? leaving(settled, n, host) : null
    const addresses = newAddresses(n, host)
    const where = gone || moved || predicted
    return (
      <section ref={notice} tabIndex={-1} className={styles.trial} aria-labelledby={titleId}>
        <span id={titleId} className={styles.title}>
          {t.connection.trialTitle}
        </span>
        <span className={styles.time}>
          {gone
            ? t.connection.probablyKept
            : over
              ? t.connection.waiting
              : t.connection.trialUntil(countdown(left))}
        </span>
        {where ? (
          <>
            {gone ? null : (
              <span>
                {moved
                  ? t.connection.moved
                  : predicted === 'router'
                    ? t.connection.routerMove
                    : t.connection.linkMove}
              </span>
            )}
            {addresses.length ? (
              <>
                <span>{gone ? t.connection.openNew : t.connection.openAt}</span>
                <ul className={styles.links}>
                  {addresses.map((a) => {
                    const url = siteAt(a, globalThis.location)
                    return (
                      <li key={a}>
                        <a href={url}>{url}</a>
                      </li>
                    )
                  })}
                </ul>
              </>
            ) : (
              <span>{gone ? t.connection.findNew : t.connection.findAddress}</span>
            )}
            <span>{t.connection.certificate}</span>
          </>
        ) : keeping ? (
          <span role="status">{t.connection.checking}</span>
        ) : canConfirm ? (
          <div className={styles.row}>
            <Button
              size="small"
              variant="primary"
              onClick={() => {
                setError(null)
                setAsked(true)
              }}
            >
              {t.connection.keep}
            </Button>
          </div>
        ) : null}
        <ActionError error={error} />
      </section>
    )
  }

  if (!outcome) return null
  return (
    <div className={cx(styles.trial, styles.outcome, outcome === 'kept' && styles.done)}>
      <span role="status">{outcome === 'kept' ? t.connection.kept : t.connection.reverted}</span>
      <Button
        size="small"
        variant="ghost"
        onClick={() => {
          setOutcome(null)
        }}
      >
        {t.common.close}
      </Button>
    </div>
  )
}
