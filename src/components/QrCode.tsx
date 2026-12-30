// SPDX-License-Identifier: AGPL-3.0-or-later
// A QR code drawn as one SVG path. Always dark on white with a quiet zone, which
// phone cameras need, also in the dark theme.
import { useMemo } from 'react'
import { encode } from 'uqr'
import styles from './QrCode.module.css'

export function QrCode({
  value,
  label,
  size = 200,
}: {
  value: string
  label: string
  size?: number
}) {
  const { path, modules } = useMemo(() => {
    const qr = encode(value, { ecc: 'M', border: 4 })
    let d = ''
    qr.data.forEach((row, y) => {
      row.forEach((dark, x) => {
        if (dark) d += `M${String(x)} ${String(y)}h1v1h-1z`
      })
    })
    return { path: d, modules: qr.size }
  }, [value])

  return (
    <svg
      className={styles.qr}
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${String(modules)} ${String(modules)}`}
      shapeRendering="crispEdges"
    >
      <rect width={modules} height={modules} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}
