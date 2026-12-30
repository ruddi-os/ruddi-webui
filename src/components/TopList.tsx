// SPDX-License-Identifier: AGPL-3.0-or-later
// Ranked list with a thin meter per row ("meter list"): the name, a bar and the figure.
import type { TopItem } from '../api/types.ts'
import { useI18n } from '../i18n/context.ts'
import styles from './TopList.module.css'

export function TopList({
  items,
  tone,
  label,
}: {
  items: readonly TopItem[]
  tone: 'blocked' | 'neutral'
  label: string
}) {
  const { fmt } = useI18n()
  const max = Math.max(1, ...items.map((item) => item.count))
  return (
    <ol className={styles.list} aria-label={label}>
      {items.map((item) => (
        <li key={item.name} className={styles.row}>
          <span className={styles.name} title={item.name}>
            {item.name}
          </span>
          <span className={styles.count}>{fmt.number(item.count)}</span>
          <svg
            className={styles.meter}
            aria-hidden="true"
            focusable="false"
            viewBox="0 0 100 6"
            preserveAspectRatio="none"
          >
            <rect className={styles.track} x="0" y="0" width="100" height="6" rx="3" />
            <rect
              className={tone === 'blocked' ? styles.fillBlocked : styles.fillNeutral}
              x="0"
              y="0"
              width={Math.max(2, (item.count / max) * 100)}
              height="6"
              rx="3"
            />
          </svg>
        </li>
      ))}
    </ol>
  )
}
