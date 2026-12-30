// SPDX-License-Identifier: AGPL-3.0-or-later
// Layout for every signed-in page: sidebar navigation, top bar and main content.
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { updatesQuery } from '../api/queries.ts'
import type { Session } from '../api/types.ts'
import { useI18n } from '../i18n/context.ts'
import { isDemo } from '../lib/env.ts'
import { cx } from '../lib/cx.ts'
import { AccountMenu } from './AccountMenu.tsx'
import { BlockingControl } from './BlockingControl.tsx'
import { Icon, type IconName } from './Icon.tsx'
import { Logo } from './Logo.tsx'
import { NetworkTrial } from './NetworkTrial.tsx'
import { Button } from './ui.tsx'
import styles from './AppShell.module.css'

type NavKey = keyof ReturnType<typeof useI18n>['t']['nav']
type NavTo =
  | '/'
  | '/queries'
  | '/lists'
  | '/clients'
  | '/local-dns'
  | '/network'
  | '/dhcp'
  | '/upstreams'
  | '/time'
  | '/tools'
  | '/diagnostics'
  | '/updates'
  | '/system'
  | '/users'

const NAV: readonly {
  section: NavKey
  items: readonly { to: NavTo; label: NavKey; icon: IconName }[]
}[] = [
  {
    section: 'overview',
    items: [
      { to: '/', label: 'dashboard', icon: 'dashboard' },
      { to: '/queries', label: 'queries', icon: 'queries' },
    ],
  },
  {
    section: 'filtering',
    items: [
      { to: '/lists', label: 'lists', icon: 'lists' },
      { to: '/clients', label: 'clients', icon: 'clients' },
    ],
  },
  {
    section: 'network',
    items: [
      { to: '/network', label: 'connection', icon: 'connection' },
      { to: '/local-dns', label: 'localDns', icon: 'localDns' },
      { to: '/dhcp', label: 'dhcp', icon: 'dhcp' },
      { to: '/upstreams', label: 'upstreams', icon: 'upstreams' },
      { to: '/time', label: 'time', icon: 'time' },
    ],
  },
  {
    section: 'maintenance',
    items: [
      { to: '/tools', label: 'tools', icon: 'tools' },
      { to: '/diagnostics', label: 'diagnostics', icon: 'diagnostics' },
      { to: '/updates', label: 'updates', icon: 'updates' },
      { to: '/system', label: 'system', icon: 'system' },
      { to: '/users', label: 'users', icon: 'users' },
    ],
  },
]

export function AppShell({ session, children }: { session: Session; children: ReactNode }) {
  const { t } = useI18n()
  const [navOpen, setNavOpen] = useState(false)
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [navPath, setNavPath] = useState(pathname)

  // Close the mobile menu after navigating (adjusting state during render, as React
  // recommends, rather than in an effect).
  if (pathname !== navPath) {
    setNavPath(pathname)
    setNavOpen(false)
  }

  useEffect(() => {
    if (!navOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNavOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [navOpen])

  return (
    <div className={cx(styles.shell, navOpen && styles.navOpen)}>
      <a className={styles.skip} href="#main">
        {t.app.skipToContent}
      </a>

      <aside className={styles.sidebar} id="sidebar">
        <div className={styles.brand}>
          <Link to="/" className={styles.brandLink}>
            <Logo height={34} />
          </Link>
          <Button
            variant="plain"
            className={styles.closeNav}
            aria-label={t.app.closeMenu}
            onClick={() => {
              setNavOpen(false)
            }}
          >
            <Icon name="close" />
          </Button>
        </div>
        <nav aria-label={t.app.mainNav} className={styles.nav}>
          {NAV.map((group) => (
            <div key={group.section} className={styles.navGroup}>
              <p className={styles.navSection} id={`nav-${group.section}`}>
                {t.nav[group.section]}
              </p>
              <ul aria-labelledby={`nav-${group.section}`}>
                {group.items.map((item) => (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      className={styles.navLink}
                      activeOptions={{ exact: item.to === '/' }}
                    >
                      <Icon name={item.icon} />
                      {t.nav[item.label]}
                      {item.to === '/updates' ? <UpdateNotice /> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className={styles.sidebarFooter}>
          <Link to="/about" className={styles.navLink}>
            <Icon name="about" />
            {t.nav.about}
          </Link>
        </div>
      </aside>

      <button
        type="button"
        className={styles.backdrop}
        aria-label={t.app.closeMenu}
        tabIndex={-1}
        onClick={() => {
          setNavOpen(false)
        }}
      />

      <div className={styles.column}>
        <header className={styles.topbar}>
          <Button
            variant="plain"
            className={styles.openNav}
            aria-label={t.app.openMenu}
            aria-controls="sidebar"
            aria-expanded={navOpen}
            onClick={() => {
              setNavOpen(true)
            }}
          >
            <Icon name="menu" />
          </Button>
          <span className={styles.topbarLogo}>
            <Logo variant="symbol" height={28} />
          </span>
          <div className={styles.topbarEnd}>
            <BlockingControl canChange={session.user.role === 'admin'} />
            <AccountMenu session={session} />
          </div>
        </header>
        {isDemo ? (
          <p className={styles.demo} role="note">
            {t.app.demoBanner}
          </p>
        ) : null}
        <NetworkTrial canConfirm={session.user.role === 'admin'} />
        <main id="main" tabIndex={-1} className={styles.main}>
          {children}
        </main>
      </div>
    </div>
  )
}

/** Tells the owner about a version that waits for them. Automatic updates need no notice. */
function UpdateNotice() {
  const { t } = useI18n()
  const { data } = useQuery(updatesQuery)
  if (!data || data.mode === 'install') return null
  if (!data.available && data.phase !== 'ready') return null
  return (
    <>
      <span className={styles.navNotice} aria-hidden="true">
        {t.updates.newShort}
      </span>
      <span className="sr-only">{t.updates.newVersion}</span>
    </>
  )
}
