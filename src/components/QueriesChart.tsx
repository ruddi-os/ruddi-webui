// SPDX-License-Identifier: AGPL-3.0-or-later
// Stacked column chart: allowed and blocked queries per hour. Hand-drawn SVG, so no
// charting library weighs on the bundle. Follows the project's chart rules: thin
// columns (max 24px) with a 4px rounded data end and a square baseline, 2px surface
// gaps, hairline grid, a legend, a hover and keyboard tooltip, and a table view.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { HistoryBucket } from '../api/types.ts'
import { useI18n } from '../i18n/context.ts'
import { niceMax } from '../lib/chart.ts'
import { Button } from './ui.tsx'
import styles from './QueriesChart.module.css'

const HEIGHT = 220
const MARGIN = { top: 12, right: 8, bottom: 28, left: 48 }
const GAP = 2
const RADIUS = 4

/** A rectangle with rounded top corners and a square bottom. */
function topRoundedRect(x: number, y: number, w: number, h: number, r: number): string {
  const radius = Math.min(r, w / 2, h)
  return [
    `M${x},${y + h}`,
    `V${y + radius}`,
    `Q${x},${y} ${x + radius},${y}`,
    `H${x + w - radius}`,
    `Q${x + w},${y} ${x + w},${y + radius}`,
    `V${y + h}`,
    'Z',
  ].join(' ')
}

export function QueriesChart({ buckets }: { buckets: readonly HistoryBucket[] }) {
  const { t, fmt } = useI18n()
  const container = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  const [active, setActive] = useState<number | null>(null)
  const [showTable, setShowTable] = useState(false)
  const tableId = useId()

  useEffect(() => {
    const element = container.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.floor(entry.contentRect.width)))
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [])

  const totals = useMemo(
    () => ({
      allowed: buckets.reduce((sum, b) => sum + b.allowed, 0),
      blocked: buckets.reduce((sum, b) => sum + b.blocked, 0),
    }),
    [buckets],
  )

  const plotW = width - MARGIN.left - MARGIN.right
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom
  const yMax = niceMax(Math.max(...buckets.map((b) => b.allowed + b.blocked), 0))
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax)
  const band = buckets.length ? plotW / buckets.length : plotW
  const barW = Math.max(2, Math.min(24, band * 0.64))
  const y = (value: number) => MARGIN.top + plotH - (value / yMax) * plotH
  const labelEvery = width < 480 ? 6 : 3

  const activeBucket = active === null ? undefined : buckets[active]
  const summary = t.dashboard.chartSummary(fmt.number(totals.allowed), fmt.number(totals.blocked))
  const describe = (b: HistoryBucket) =>
    `${fmt.hour(b.start)}: ${t.dashboard.blockedSeries} ${fmt.number(b.blocked)}, ${t.dashboard.allowed} ${fmt.number(b.allowed)}, ${t.dashboard.total} ${fmt.number(b.allowed + b.blocked)}`

  const onKeyDown = (event: KeyboardEvent) => {
    if (!buckets.length) return
    const last = buckets.length - 1
    const current = active ?? last
    const next =
      event.key === 'ArrowLeft'
        ? Math.max(0, current - 1)
        : event.key === 'ArrowRight'
          ? Math.min(last, current + 1)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    if (next !== null) {
      event.preventDefault()
      setActive(next)
    } else if (event.key === 'Escape') {
      setActive(null)
    }
  }

  const tooltipLeft =
    active === null
      ? 0
      : Math.min(width - 180, Math.max(0, MARGIN.left + band * active + band / 2 - 90))

  return (
    <div className={styles.chart}>
      <div className={styles.toolbar}>
        <ul className={styles.legend}>
          <li>
            <span className={styles.swatch} data-series="blocked" aria-hidden="true" />
            {t.dashboard.blockedSeries}
          </li>
          <li>
            <span className={styles.swatch} data-series="allowed" aria-hidden="true" />
            {t.dashboard.allowed}
          </li>
        </ul>
        <Button
          size="small"
          variant="ghost"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => {
            setShowTable((v) => !v)
          }}
        >
          {showTable ? t.dashboard.hideTable : t.dashboard.showTable}
        </Button>
      </div>

      {/* A composite widget: one tab stop, arrow keys move between hours. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={container}
        className={styles.plot}
        role="group"
        aria-label={summary}
        aria-roledescription="chart"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setActive(null)
        }}
        onPointerLeave={() => {
          setActive(null)
        }}
      >
        <svg width={width} height={HEIGHT} aria-hidden="true" focusable="false">
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={MARGIN.left}
                x2={width - MARGIN.right}
                y1={y(tick)}
                y2={y(tick)}
                className={tick === 0 ? styles.baseline : styles.grid}
              />
              <text
                x={MARGIN.left - 8}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className={styles.tick}
              >
                {fmt.compact(tick)}
              </text>
            </g>
          ))}
          {buckets.map((b, i) => {
            const x = MARGIN.left + band * i + (band - barW) / 2
            const allowedTop = y(b.allowed)
            const allowedH = MARGIN.top + plotH - allowedTop
            const blockedTop = y(b.allowed + b.blocked)
            // The surface gap separates the two segments.
            const blockedH = Math.max(0, allowedTop - blockedTop - GAP)
            const dimmed = active !== null && active !== i
            return (
              <g
                key={b.start}
                className={dimmed ? styles.dimmed : undefined}
                onPointerEnter={() => {
                  setActive(i)
                }}
              >
                {/* Hit target: the whole band, taller than the bar. */}
                <rect
                  x={MARGIN.left + band * i}
                  y={MARGIN.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                />
                {allowedH > 0 ? (
                  <path
                    d={
                      b.blocked > 0 && blockedH > 0
                        ? `M${x},${allowedTop} h${barW} V${MARGIN.top + plotH} h${-barW} Z`
                        : topRoundedRect(x, allowedTop, barW, allowedH, RADIUS)
                    }
                    className={styles.allowed}
                  />
                ) : null}
                {blockedH > 0 ? (
                  <path
                    d={topRoundedRect(x, blockedTop, barW, blockedH, RADIUS)}
                    className={styles.blocked}
                  />
                ) : null}
                {i % labelEvery === 0 ? (
                  <text
                    x={MARGIN.left + band * i + band / 2}
                    y={HEIGHT - 8}
                    textAnchor="middle"
                    className={styles.tick}
                  >
                    {fmt.hour(b.start)}
                  </text>
                ) : null}
              </g>
            )
          })}
        </svg>

        {activeBucket ? (
          <div className={styles.tooltip} style={{ left: tooltipLeft }} aria-hidden="true">
            <p className={styles.tooltipTitle}>{fmt.hour(activeBucket.start)}</p>
            <dl>
              <div>
                <dt>
                  <span className={styles.key} data-series="blocked" />
                  {t.dashboard.blockedSeries}
                </dt>
                <dd>{fmt.number(activeBucket.blocked)}</dd>
              </div>
              <div>
                <dt>
                  <span className={styles.key} data-series="allowed" />
                  {t.dashboard.allowed}
                </dt>
                <dd>{fmt.number(activeBucket.allowed)}</dd>
              </div>
              <div>
                <dt>{t.dashboard.total}</dt>
                <dd>{fmt.number(activeBucket.allowed + activeBucket.blocked)}</dd>
              </div>
            </dl>
          </div>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {activeBucket ? describe(activeBucket) : ''}
        </p>
      </div>

      <div id={tableId} hidden={!showTable}>
        {showTable ? (
          <table className={styles.table}>
            <caption className="sr-only">{t.dashboard.chartTitle}</caption>
            <thead>
              <tr>
                <th scope="col">{t.dashboard.hour}</th>
                <th scope="col">{t.dashboard.blockedSeries}</th>
                <th scope="col">{t.dashboard.allowed}</th>
                <th scope="col">{t.dashboard.total}</th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((b) => (
                <tr key={b.start}>
                  <th scope="row">{fmt.hour(b.start)}</th>
                  <td>{fmt.number(b.blocked)}</td>
                  <td>{fmt.number(b.allowed)}</td>
                  <td>{fmt.number(b.allowed + b.blocked)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>
    </div>
  )
}
