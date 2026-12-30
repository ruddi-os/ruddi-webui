// SPDX-License-Identifier: AGPL-3.0-or-later
import { Fragment } from 'react'

/** A domain or host name that wraps only after a dot, never inside a label. */
export function DomainName({ name }: { name: string }) {
  const labels = name.split('.')
  return (
    <>
      {labels.map((label, i) => (
        <Fragment key={i}>
          {label}
          {i < labels.length - 1 ? (
            <>
              .<wbr />
            </>
          ) : null}
        </Fragment>
      ))}
    </>
  )
}
