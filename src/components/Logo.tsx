// SPDX-License-Identifier: AGPL-3.0-or-later
import lockup from '../assets/brand/ruddi-lockup.svg'
import lockupDark from '../assets/brand/ruddi-lockup-dark.svg'
import symbol from '../assets/brand/ruddi-symbol.svg'
import symbolDark from '../assets/brand/ruddi-symbol-dark.svg'

const sources = {
  lockup: { light: lockup, dark: lockupDark, ratio: 504.1 / 128 },
  symbol: { light: symbol, dark: symbolDark, ratio: 1 },
}

/** The RuDDI OS logo in its light or dark variant, following the active theme. */
export function Logo({
  variant = 'lockup',
  height = 32,
  className,
}: {
  variant?: 'lockup' | 'symbol'
  height?: number
  className?: string
}) {
  const source = sources[variant]
  const width = Math.round(height * source.ratio)
  // Only one image is displayed at a time (CSS), so screen readers read one name.
  return (
    <span className={className}>
      <img className="only-light" src={source.light} alt="RuDDI OS" width={width} height={height} />
      <img className="only-dark" src={source.dark} alt="RuDDI OS" width={width} height={height} />
    </span>
  )
}
