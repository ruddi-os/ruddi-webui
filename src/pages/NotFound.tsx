// SPDX-License-Identifier: AGPL-3.0-or-later
import { Link } from '@tanstack/react-router'
import { Card, PageHeader } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import styles from './pages.module.css'

export function NotFoundPage() {
  const { t } = useI18n()
  return (
    <main className={styles.narrowPage}>
      <PageHeader title={t.notFound.title} />
      <Card>
        <p>{t.notFound.body}</p>
        <p>
          <Link to="/">{t.notFound.back}</Link>
        </p>
      </Card>
    </main>
  )
}
