// SPDX-License-Identifier: AGPL-3.0-or-later
import { useMutation, useQuery } from '@tanstack/react-query'
import { isApiError } from '../api/client.ts'
import { diagnosticsQuery, fetchSupportFile, useIsAdmin } from '../api/queries.ts'
import type { Diagnostic } from '../api/types.ts'
import { ActionError } from '../components/forms.tsx'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  type Tone,
} from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { downloadText } from '../lib/download.ts'
import { useNow } from '../lib/useNow.ts'
import styles from './pages.module.css'

const tone: Record<Diagnostic['severity'], Tone> = {
  info: 'neutral',
  warning: 'warning',
  error: 'critical',
}

export function DiagnosticsPage() {
  const { t, fmt } = useI18n()
  const diagnostics = useQuery(diagnosticsQuery)
  const isAdmin = useIsAdmin()

  return (
    <div className={styles.stack}>
      <PageHeader title={t.diagnostics.title} subtitle={t.diagnostics.subtitle} />
      {diagnostics.data ? (
        diagnostics.data.items.length === 0 ? (
          <Card>
            <EmptyState>
              <Badge tone="good">{t.diagnostics.none}</Badge>
            </EmptyState>
          </Card>
        ) : (
          <ul className={styles.diagList}>
            {diagnostics.data.items.map((item) => (
              <li key={item.id} className={styles.diagItem}>
                <Badge tone={tone[item.severity]}>{t.diagnostics.severities[item.severity]}</Badge>
                {/* Known codes are translated; the server's English text is the detail. */}
                <h2>{t.diagnostics.codes[item.code] ?? item.code}</h2>
                <p>{item.message}</p>
                <p className={styles.muted}>
                  <time dateTime={item.since} title={fmt.dateTime(item.since)}>
                    {t.diagnostics.since(fmt.relative(item.since))}
                  </time>
                </p>
              </li>
            ))}
          </ul>
        )
      ) : diagnostics.isError ? (
        <Card>
          <ErrorState error={diagnostics.error} onRetry={() => void diagnostics.refetch()} />
        </Card>
      ) : (
        <Loading />
      )}
      {isAdmin ? <SupportCard /> : null}
    </div>
  )
}

/** Downloads the file for support, which the device can take two minutes to make. */
function SupportCard() {
  const { t } = useI18n()
  const make = useMutation({
    mutationFn: fetchSupportFile,
    onSuccess: ({ text, filename }) => {
      downloadText(filename, text)
    },
  })
  const now = useNow(make.isPending ? 1000 : null)
  const seconds = Math.max(0, Math.floor((now - make.submittedAt) / 1000))
  return (
    <Card title={t.diagnostics.supportTitle}>
      <div className={styles.cardStack}>
        <p className={styles.stepsIntro}>{t.diagnostics.supportIntro}</p>
        <p className={styles.small}>{t.diagnostics.supportPrivacy}</p>
        <span>
          <Button
            variant="primary"
            disabled={make.isPending}
            onClick={() => {
              make.mutate()
            }}
          >
            {t.diagnostics.supportMake}
          </Button>
        </span>
        <p role="status" className={styles.small}>
          {make.isPending
            ? t.diagnostics.supportMaking(seconds)
            : make.data
              ? t.diagnostics.supportSaved(make.data.filename)
              : null}
        </p>
        {isApiError(make.error, 409) ? (
          <p className={styles.small} role="alert">
            {t.diagnostics.supportBusy}
          </p>
        ) : (
          <ActionError error={make.error} />
        )}
      </div>
    </Card>
  )
}
