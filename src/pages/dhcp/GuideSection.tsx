// SPDX-License-Identifier: AGPL-3.0-or-later
// The steps that move handing out addresses from the router to RuDDI, with what
// the page can tell is done already.
import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { networkQuery } from '../../api/queries.ts'
import type { Dhcp } from '../../api/types.ts'
import { Badge, Card } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { cx } from '../../lib/cx.ts'
import { hasFixedAddress } from '../../lib/dhcp.ts'
import styles from '../pages.module.css'

export function GuideSection({ dhcp }: { dhcp: Dhcp }) {
  const { t } = useI18n()
  const network = useQuery(networkQuery)
  const noNetwork = dhcp.scopes.length === 0
  const loose = dhcp.scopes.some((s) => s.deviceAddressFixed === false)
  // Before there is a network, any fixed address of the device counts.
  const fixed = noNetwork
    ? network.data
      ? hasFixedAddress(network.data)
      : null
    : !loose && dhcp.scopes.some((s) => s.deviceAddressFixed)
  // Once DHCP is on, a router that still serves shows as another server.
  const routerOff = dhcp.enabled
    ? !dhcp.scopes.some((s) => s.status?.state === 'other_server')
    : null
  const g = t.dhcp.guide

  return (
    <Card title={g.title}>
      <div className={styles.cardStack}>
        <p className={styles.stepsIntro}>{dhcp.enabled ? g.introOn : g.intro}</p>
        <ol className={cx(styles.steps, styles.guideSteps)}>
          <GuideStep title={g.fixed} done={fixed}>
            {g.fixedHelp} <Link to="/network">{t.dhcp.openConnection}</Link>
          </GuideStep>
          <GuideStep title={g.network} done={!noNetwork}>
            {g.networkHelp} <Link to="/dhcp">{g.openServer}</Link>
          </GuideStep>
          <GuideStep title={g.router} done={routerOff}>
            {g.routerHelp}
          </GuideStep>
          <GuideStep title={g.turnOn} done={dhcp.enabled}>
            {g.turnOnHelp} <Link to="/dhcp">{g.openServer}</Link>
          </GuideStep>
        </ol>
      </div>
    </Card>
  )
}

/** One step; `done` is null when the page can't tell. */
function GuideStep({
  title,
  done,
  children,
}: {
  title: string
  done: boolean | null
  children: ReactNode
}) {
  const { t } = useI18n()
  return (
    <li>
      <p className={styles.guideTitle}>
        <strong>{title}</strong>{' '}
        {done === null ? null : done ? (
          <Badge tone="good">{t.dhcp.stepDone}</Badge>
        ) : (
          <Badge tone="neutral">{t.dhcp.stepToDo}</Badge>
        )}
      </p>
      <p className={cx(styles.small, styles.muted)}>{children}</p>
    </li>
  )
}
