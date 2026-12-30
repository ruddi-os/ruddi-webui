// SPDX-License-Identifier: AGPL-3.0-or-later
// About page with the notices the AGPL asks an interactive network program to show.
import licenseUrl from '../../LICENSE?url'
import { Icon } from '../components/Icon.tsx'
import { Logo } from '../components/Logo.tsx'
import { Card, PageHeader } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { appVersion, sourceUrl } from '../lib/env.ts'
import styles from './pages.module.css'

export function AboutPage() {
  const { t } = useI18n()
  return (
    <div className={styles.stack}>
      <PageHeader title={t.about.title} />
      <Card>
        <div className={styles.about}>
          <Logo height={48} />
          <p>{t.about.version(appVersion)}</p>
          <p>{t.about.license}</p>
          <p className={styles.muted}>{t.about.warranty}</p>
          <ul className={styles.links}>
            {sourceUrl ? (
              <li>
                <a href={sourceUrl} target="_blank" rel="noreferrer noopener">
                  <Icon name="external" size={16} />
                  {t.about.source}
                </a>
              </li>
            ) : null}
            <li>
              <a href={licenseUrl} target="_blank" rel="noreferrer noopener">
                <Icon name="external" size={16} />
                {t.about.licenseLink}
              </a>
            </li>
          </ul>
          <p className={styles.small}>{t.about.trademark}</p>
        </div>
      </Card>
    </div>
  )
}
