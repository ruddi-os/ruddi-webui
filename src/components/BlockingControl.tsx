// SPDX-License-Identifier: AGPL-3.0-or-later
// Shows whether blocking is on and lets an admin pause it for a set time, or until
// resumed, and resume it.
import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { blockingQuery, useSetBlocking } from '../api/queries.ts'
import { useI18n } from '../i18n/context.ts'
import { Icon } from './Icon.tsx'
import { Popover } from './Popover.tsx'
import { inputClass } from './inputClass.ts'
import { Badge, Button } from './ui.tsx'
import styles from './BlockingControl.module.css'

const PRESETS = [
  { key: 'for30s', seconds: 30 },
  { key: 'for5m', seconds: 300 },
  { key: 'for1h', seconds: 3600 },
  { key: 'untilResumed', seconds: null },
] as const

export function BlockingControl({ canChange }: { canChange: boolean }) {
  const { t, fmt } = useI18n()
  const { data } = useQuery(blockingQuery)
  const setBlocking = useSetBlocking()
  const [minutes, setMinutes] = useState('15')
  const minutesId = useId()
  const hintId = useId()

  if (!data) return null
  const paused = data.state === 'paused'

  const status = paused ? (
    <Badge tone="warning">
      {data.pausedUntil ? t.blocking.pausedUntil(fmt.hour(data.pausedUntil)) : t.blocking.paused}
    </Badge>
  ) : (
    <Badge tone="good">{t.blocking.enabled}</Badge>
  )

  return (
    <div className={styles.control}>
      <span aria-live="polite">{status}</span>
      {!canChange ? (
        <span id={hintId} className="sr-only">
          {t.blocking.readOnlyHint}
        </span>
      ) : null}
      {paused ? (
        <Button
          size="small"
          disabled={!canChange || setBlocking.isPending}
          aria-describedby={canChange ? undefined : hintId}
          title={canChange ? undefined : t.blocking.readOnlyHint}
          onClick={() => {
            setBlocking.mutate({ state: 'enabled' })
          }}
        >
          <Icon name="play" size={16} />
          {t.blocking.resume}
        </Button>
      ) : (
        <Popover
          variant="default"
          disabled={!canChange}
          panelLabel={t.blocking.pauseFor}
          button={
            <>
              <Icon name="pause" size={16} />
              <span className={styles.buttonText}>{t.blocking.pause}</span>
            </>
          }
          buttonLabel={t.blocking.pause}
        >
          {(close) => (
            <div className={styles.panel}>
              <p className={styles.heading}>{t.blocking.pauseFor}</p>
              <ul className={styles.presets}>
                {PRESETS.map((preset) => (
                  <li key={preset.key}>
                    <button
                      type="button"
                      className={styles.preset}
                      onClick={() => {
                        setBlocking.mutate({ state: 'paused', durationSeconds: preset.seconds })
                        close()
                      }}
                    >
                      {t.blocking[preset.key]}
                    </button>
                  </li>
                ))}
              </ul>
              <form
                className={styles.custom}
                onSubmit={(event) => {
                  event.preventDefault()
                  const value = Number.parseInt(minutes, 10)
                  if (!Number.isFinite(value) || value < 1 || value > 1440) return
                  setBlocking.mutate({ state: 'paused', durationSeconds: value * 60 })
                  close()
                }}
              >
                <label htmlFor={minutesId}>{t.blocking.customMinutes}</label>
                <div className={styles.customRow}>
                  <input
                    id={minutesId}
                    className={inputClass}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={1440}
                    required
                    value={minutes}
                    onChange={(event) => {
                      setMinutes(event.target.value)
                    }}
                  />
                  <Button type="submit" variant="primary" size="small">
                    {t.blocking.apply}
                  </Button>
                </div>
              </form>
            </div>
          )}
        </Popover>
      )}
    </div>
  )
}
