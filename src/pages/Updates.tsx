// SPDX-License-Identifier: AGPL-3.0-or-later
import { useId, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  isUpdating,
  updatesQuery,
  useChangeUpdateSettings,
  useCheckForUpdates,
  useInstallUpdate,
  useIsAdmin,
} from '../api/queries.ts'
import type { UpdateMode, UpdateStatus } from '../api/types.ts'
import { DataTable, type DataColumn } from '../components/DataTable.tsx'
import { ActionError, ConfirmButton, ReadOnlyNote } from '../components/forms.tsx'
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
import { cx } from '../lib/cx.ts'
import styles from './pages.module.css'

type HistoryRow = UpdateStatus['history'][number]

const resultTone: Record<HistoryRow['result'], Tone> = {
  committed: 'good',
  rolled_back: 'warning',
  failed: 'warning',
}

export function UpdatesPage() {
  const { t } = useI18n()
  const isAdmin = useIsAdmin()
  const updates = useQuery(updatesQuery)
  const u = updates.data

  return (
    <div className={styles.stack}>
      <PageHeader title={t.updates.title} subtitle={t.updates.subtitle} />
      {isAdmin ? null : <ReadOnlyNote />}
      {u ? (
        <>
          <NewVersion status={u} connected={updates.failureCount === 0} canChange={isAdmin} />
          <ModeCard mode={u.mode} canChange={isAdmin} />
          <Slots status={u} />
          <History rows={u.history} />
        </>
      ) : updates.isError ? (
        <Card>
          <ErrorState error={updates.error} onRetry={() => void updates.refetch()} />
        </Card>
      ) : (
        <Loading />
      )}
    </div>
  )
}

/** What is new, what the device is doing about it, and the buttons for it. */
function NewVersion({
  status: u,
  connected,
  canChange,
}: {
  status: UpdateStatus
  connected: boolean
  canChange: boolean
}) {
  const { t, fmt } = useI18n()
  const check = useCheckForUpdates()
  const install = useInstallUpdate()
  const busy = isUpdating(u)
  const installed = u.phase === 'ready'
  // After an install the message only repeats what the page already says.
  const problem = u.phase === 'idle' && u.message !== u.lastCheckError ? u.message : null

  return (
    <Card
      title={t.updates.newVersion}
      actions={
        canChange && !busy && !installed && u.configured ? (
          <Button
            size="small"
            disabled={check.isPending}
            onClick={() => {
              check.mutate()
            }}
          >
            {t.updates.checkNow}
          </Button>
        ) : undefined
      }
    >
      <div className={styles.updateBody}>
        <Headline status={u} />

        {u.available ? (
          <>
            {u.available.summary ? <p>{u.available.summary}</p> : null}
            {u.available.failedBefore ? <p>{t.updates.failedBefore}</p> : null}
            {u.phase === 'idle' && !u.available.failedBefore ? (
              <p className={styles.muted}>
                {u.mode === 'install' ? t.updates.installsAtNight : t.updates.installsByOwner}
              </p>
            ) : null}
          </>
        ) : null}

        {installed && u.mode === 'install' ? (
          <p className={styles.muted}>{t.updates.restartsAtNight}</p>
        ) : null}

        <div role="status" className={styles.updateBody}>
          {busy ? <Progress status={u} connected={connected} /> : null}
          {problem ? <p>{problem}</p> : null}
          {u.lastCheckError && !busy ? <p>{t.updates.checkFailed(u.lastCheckError)}</p> : null}
          {u.configured ? null : <p>{t.updates.notConfigured}</p>}
        </div>

        {canChange && !busy && (installed || u.available) ? (
          <div className={styles.updateActions}>
            {installed ? (
              <ConfirmButton
                key="restart"
                label={t.updates.restart}
                question={t.updates.restartQuestion}
                confirmLabel={t.updates.restartYes}
                pending={install.isPending}
                onConfirm={() => {
                  install.mutate()
                }}
              />
            ) : u.available ? (
              <ConfirmButton
                key={u.available.version}
                label={t.updates.install}
                question={t.updates.installQuestion(u.available.version)}
                confirmLabel={t.updates.installYes}
                pending={install.isPending}
                onConfirm={() => {
                  install.mutate()
                }}
              />
            ) : null}
          </div>
        ) : null}
        <ActionError error={install.error ?? check.error} />

        <p className={cx(styles.updateFacts, styles.muted)}>
          <span>
            {t.updates.channel}: {t.updates.channels[u.channel]}
          </span>
          {u.lastCheck ? (
            <span>
              {t.updates.lastCheck}:{' '}
              <time dateTime={u.lastCheck} title={fmt.dateTime(u.lastCheck)}>
                {fmt.relative(u.lastCheck)}
              </time>
            </span>
          ) : null}
          {u.nextCheck ? (
            <span>
              {t.updates.nextCheck}: <time dateTime={u.nextCheck}>{fmt.dateTime(u.nextCheck)}</time>
            </span>
          ) : null}
        </p>
      </div>
    </Card>
  )
}

function Headline({ status: u }: { status: UpdateStatus }) {
  const { t, fmt } = useI18n()
  const version = u.available?.version ?? u.other.version
  if (u.phase === 'ready' && version) {
    return (
      <p className={styles.updateFacts}>
        <Badge tone="patina">{t.updates.waiting(version)}</Badge>
      </p>
    )
  }
  if (u.available) {
    return (
      <p className={styles.updateFacts}>
        <Badge tone="patina">{t.updates.available(u.available.version)}</Badge>
        {u.available.security ? <Badge tone="warning">{t.updates.securityFix}</Badge> : null}
        {u.available.sizeBytes === null ? null : (
          <span>{t.updates.download(fmt.bytes(u.available.sizeBytes))}</span>
        )}
        {u.available.notesUrl ? (
          <a href={u.available.notesUrl} target="_blank" rel="noreferrer noopener">
            {t.updates.releaseNotes}
          </a>
        ) : null}
      </p>
    )
  }
  // "Up to date" only when a check has said so.
  if (!u.configured || isUpdating(u) || u.lastCheckError) return null
  return (
    <p className={styles.updateFacts}>
      {u.lastCheck ? (
        <Badge tone="good">{t.updates.upToDate}</Badge>
      ) : (
        <Badge tone="neutral">{t.updates.notChecked}</Badge>
      )}
    </p>
  )
}

function Progress({ status: u, connected }: { status: UpdateStatus; connected: boolean }) {
  const { t } = useI18n()
  if (u.phase === 'idle' || u.phase === 'ready') return null
  const restarts = u.phase === 'installing' || u.phase === 'rebooting'
  return (
    <>
      <p>
        <strong>{t.updates.phases[u.phase]}</strong>
      </p>
      {u.phase === 'installing' ? (
        <progress
          className={styles.progress}
          aria-label={t.updates.progress}
          max={100}
          value={u.percent ?? undefined}
        />
      ) : null}
      {restarts ? (
        <p className={styles.muted}>
          {connected
            ? u.phase === 'installing'
              ? t.updates.restartsAfter
              : null
            : t.updates.noConnection}{' '}
          {t.updates.reconnects}
        </p>
      ) : null}
    </>
  )
}

const MODES = ['install', 'check'] as const satisfies readonly UpdateMode[]

/** Automatic or manual. A choice is saved at once. */
function ModeCard({ mode, canChange }: { mode: UpdateMode; canChange: boolean }) {
  const { t } = useI18n()
  const change = useChangeUpdateSettings()
  const id = useId()
  // Show the choice while it is being saved.
  const shown = change.isPending ? change.variables.mode : mode

  return (
    <Card title={t.updates.mode}>
      <fieldset className={styles.choices} disabled={!canChange || change.isPending}>
        <legend className="sr-only">{t.updates.mode}</legend>
        {MODES.map((m) => (
          <div key={m} className={styles.choice}>
            <input
              type="radio"
              id={`${id}-${m}`}
              name={id}
              value={m}
              checked={shown === m}
              aria-describedby={`${id}-${m}-hint`}
              onChange={() => {
                change.mutate({ mode: m })
              }}
            />
            <label htmlFor={`${id}-${m}`} className={styles.choiceName}>
              {t.updates.modes[m]}
            </label>
            <span id={`${id}-${m}-hint`} className={cx(styles.small, styles.muted)}>
              {t.updates.modeHints[m]}
            </span>
          </div>
        ))}
      </fieldset>
      {shown === 'off' ? <p className={styles.choiceNote}>{t.updates.modeOff}</p> : null}
      <ActionError error={change.error} />
    </Card>
  )
}

function Slots({ status: u }: { status: UpdateStatus }) {
  const { t } = useI18n()
  return (
    <Card title={t.updates.slots}>
      <div className={styles.slots}>
        <div className={cx(styles.slot, styles.slotCurrent)}>
          <div className={styles.slotHeader}>
            <span>{t.updates.slot(u.current.slot)}</span>
            <Badge tone="good">{t.updates.running}</Badge>
          </div>
          <span className={styles.slotVersion}>{u.current.version}</span>
        </div>
        <div className={styles.slot}>
          <div className={styles.slotHeader}>
            <span>{t.updates.slot(u.other.slot)}</span>
            <Badge tone="neutral">{t.updates.standby}</Badge>
          </div>
          {/* The slot from the card image has no version on record, but it works. */}
          <span className={styles.slotVersion}>
            {u.other.version ?? (u.other.bootable ? t.updates.unknownVersion : t.updates.empty)}
          </span>
          <span className={cx(styles.small, styles.muted)}>
            {u.other.bootable ? t.updates.fallbackReady : t.updates.noFallback}
          </span>
        </div>
      </div>
    </Card>
  )
}

function History({ rows }: { rows: HistoryRow[] }) {
  const { t, fmt } = useI18n()
  const columns = useMemo<DataColumn<HistoryRow>[]>(
    () => [
      {
        id: 'version',
        header: t.updates.version,
        cell: (r) => <span className="num">{r.version}</span>,
      },
      {
        id: 'installed',
        header: t.updates.installedAt,
        cell: (r) => <time dateTime={r.installedAt}>{fmt.dateTime(r.installedAt)}</time>,
      },
      {
        id: 'result',
        header: t.updates.result,
        cell: (r) => (
          <>
            <Badge tone={resultTone[r.result]}>{t.updates.results[r.result]}</Badge>
            {r.reason ? <div className={styles.reason}>{r.reason}</div> : null}
          </>
        ),
      },
    ],
    [t, fmt],
  )
  if (rows.length === 0) {
    return (
      <Card title={t.updates.history}>
        <EmptyState>{t.updates.noHistory}</EmptyState>
      </Card>
    )
  }
  return (
    <Card title={t.updates.history} flush>
      <DataTable
        columns={columns}
        rows={rows}
        getRowId={(r) => `${r.version}-${r.installedAt}`}
        caption={t.updates.historyCaption}
      />
    </Card>
  )
}
