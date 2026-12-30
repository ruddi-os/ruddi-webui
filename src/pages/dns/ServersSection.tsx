// SPDX-License-Identifier: AGPL-3.0-or-later
// The upstream servers: a public service from the list, or your own, how RuDDI
// picks one, and how each one is doing. Any server can be tried before saving.
import { useId, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isApiError } from '../../api/client.ts'
import { upstreamsQuery, useChangeUpstreams, useTestUpstream } from '../../api/queries.ts'
import type { Upstream, UpstreamSelection, Upstreams } from '../../api/types.ts'
import { DataTable, type DataColumn } from '../../components/DataTable.tsx'
import { EditPanel, FormField } from '../../components/forms.tsx'
import formStyles from '../../components/forms.module.css'
import { inputClass } from '../../components/inputClass.ts'
import { Badge, Button, Card, ErrorState, Facts, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { cx } from '../../lib/cx.ts'
import { serverErrors } from '../../lib/errors.ts'
import { choiceFor, isServerProblem, parseServer } from '../../lib/upstream.ts'
import { useEditor } from '../../lib/useEditor.ts'
import styles from '../pages.module.css'

const SELECTIONS: readonly UpstreamSelection[] = ['fastest', 'failover']
const TIMEOUTS = [500, 1000, 1800, 3000, 5000, 10_000]

export function ServersSection({ isAdmin }: { isAdmin: boolean }) {
  const upstreams = useQuery(upstreamsQuery)
  const editor = useEditor<true>()
  const u = upstreams.data

  if (!u) {
    return upstreams.isError ? (
      <Card>
        <ErrorState error={upstreams.error} onRetry={() => void upstreams.refetch()} />
      </Card>
    ) : (
      <Loading />
    )
  }
  if (editor.editing) return <ServersEditor upstreams={u} onDone={editor.close} />
  return (
    <ServersCard
      upstreams={u}
      isAdmin={isAdmin}
      onChange={() => {
        editor.open(true)
      }}
    />
  )
}

function useSeconds() {
  const { t, fmt } = useI18n()
  return (ms: number) => t.dns.seconds(fmt.number(ms / 1000))
}

function ServersCard({
  upstreams: u,
  isAdmin,
  onChange,
}: {
  upstreams: Upstreams
  isAdmin: boolean
  onChange: () => void
}) {
  const { t, fmt } = useI18n()
  const seconds = useSeconds()
  const choice = choiceFor(u)
  const preset = u.presets.find((p) => p.id === choice)

  const columns = useMemo<DataColumn<Upstream>[]>(() => {
    const base: DataColumn<Upstream>[] = [
      {
        id: 'server',
        header: t.dns.server,
        cell: (s) => (
          <span className={styles.cellStack}>
            <span className={styles.mono}>{s.ip}</span>
            <span>
              {t.dns.protocols[s.protocol]}
              {s.protocol === 'udp' ? null : ` · ${s.tlsName ?? ''}`}
            </span>
          </span>
        ),
      },
      {
        id: 'health',
        header: t.dns.health,
        cell: (s) =>
          !s.status ? (
            <Badge tone="neutral">{t.dns.checking}</Badge>
          ) : (
            <span className={styles.cellStack}>
              <span>
                <Badge tone={s.status.healthy ? 'good' : 'critical'}>
                  {s.status.healthy ? t.dns.healthy : t.dns.unhealthy}
                </Badge>{' '}
                {s.status.latencyMs === null ? null : fmt.ms(s.status.latencyMs)}
              </span>
              {s.status.lastError ? <span>{t.dns.lastError(s.status.lastError)}</span> : null}
            </span>
          ),
      },
      {
        id: 'counts',
        header: t.dns.queries,
        priority: 'low',
        cell: (s) =>
          s.status ? (
            <span className={styles.cellStack}>
              <span>{t.dns.answered(fmt.number(s.status.answered))}</span>
              <span>{t.dns.failed(fmt.number(s.status.failed))}</span>
            </span>
          ) : null,
      },
    ]
    return isAdmin
      ? [
          ...base,
          {
            id: 'test',
            header: t.dns.test,
            cell: (s) => <TestCell server={s.server} name={s.ip} />,
          },
        ]
      : base
  }, [t, fmt, isAdmin])

  return (
    <Card
      title={t.dns.serversTitle}
      actions={isAdmin ? <Button onClick={onChange}>{t.dns.change}</Button> : undefined}
    >
      <div className={styles.cardStack}>
        <Facts
          items={[
            [
              t.dns.service,
              <span key="service">
                {preset?.name ?? t.dns.ownServers}{' '}
                {u.isDefault ? <Badge tone="patina">{t.dns.defaultBadge}</Badge> : null}
              </span>,
            ],
            [t.dns.selection, t.dns.selections[u.selection]],
            [t.dns.timeout, seconds(u.timeoutMs)],
          ]}
        />
        <DataTable
          columns={columns}
          rows={u.servers}
          getRowId={(s) => s.server}
          caption={t.dns.serversTitle}
        />
      </div>
    </Card>
  )
}

/** A button that asks one server once, and a line that says how it went. */
function useServerTest(server: string, name: string) {
  const { t, fmt } = useI18n()
  const test = useTestUpstream()
  const result = test.data
  const button = (
    <Button
      size="small"
      variant="ghost"
      aria-label={t.dns.testServer(name)}
      disabled={test.isPending || !server.trim()}
      onClick={() => {
        test.mutate(server.trim())
      }}
    >
      {test.isPending ? t.dns.testing : t.dns.test}
    </Button>
  )
  const status = test.isPending
    ? null
    : result
      ? result.works
        ? t.dns.works(fmt.ms(result.latencyMs))
        : t.dns.fails(result.error ?? t.dns.unhealthy)
      : isApiError(test.error, 429)
        ? t.dns.testBusy
        : test.error
          ? t.common.error
          : null
  return { button, status }
}

function TestCell({ server, name }: { server: string; name: string }) {
  const { button, status } = useServerTest(server, name)
  return (
    <span className={styles.cellStack}>
      <span>{button}</span>
      <span role="status">{status}</span>
    </span>
  )
}

/** One of your own servers: its address, a test, and a remove button. */
function ServerRow({
  index,
  text,
  error,
  onText,
  onRemove,
}: {
  index: number
  text: string
  error: string | undefined
  onText: (text: string) => void
  onRemove: (() => void) | null
}) {
  const { t } = useI18n()
  const name = t.dns.serverN(index + 1)
  const { button, status } = useServerTest(text, name)
  return (
    <div className={styles.serverRow}>
      <FormField label={name} error={error}>
        {(props) => (
          <input
            {...props}
            className={cx(inputClass, styles.mono)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={text}
            onChange={(event) => {
              onText(event.target.value)
            }}
          />
        )}
      </FormField>
      <span className={styles.serverRowActions}>
        {button}
        {onRemove ? (
          <Button
            size="small"
            variant="ghost"
            aria-label={t.dns.removeServer(index + 1)}
            onClick={onRemove}
          >
            {t.common.remove}
          </Button>
        ) : null}
      </span>
      <span role="status" className={cx(styles.small, styles.serverRowStatus)}>
        {status}
      </span>
    </div>
  )
}

interface Row {
  key: number
  text: string
}

function ServersEditor({ upstreams: u, onDone }: { upstreams: Upstreams; onDone: () => void }) {
  const { t } = useI18n()
  const seconds = useSeconds()
  const change = useChangeUpstreams()
  const id = useId()
  const [choice, setChoice] = useState(() => choiceFor(u))
  const [rows, setRows] = useState<Row[]>(() =>
    u.servers.map((s, key) => ({ key, text: s.server })),
  )
  const nextKey = useRef(u.servers.length)
  const [selection, setSelection] = useState(u.selection)
  const [timeoutMs, setTimeoutMs] = useState(u.timeoutMs)
  const [checked, setChecked] = useState(false)

  const texts = rows.map((r) => r.text.trim())
  const filled = texts.filter(Boolean)
  const local = texts.map((text, i): string | undefined => {
    if (!text) return i === 0 && !filled.length ? t.dns.problems.format : undefined
    const parsed = parseServer(text)
    if (isServerProblem(parsed)) return t.dns.problems[parsed]
    return texts.indexOf(text) !== i ? t.dns.problems.twice : undefined
  })
  // The server numbers its errors among the filled rows it was sent.
  const sent = serverErrors(change.error)
  const filledIndex = texts.map((text, i) => (text ? texts.slice(0, i).filter(Boolean).length : -1))
  const shown = (i: number) => (checked ? local[i] : undefined) ?? sent[filledIndex[i] ?? -1]
  const servers =
    choice === 'own' ? filled : (u.presets.find((p) => p.id === choice)?.servers ?? [])
  const plain = servers.some((s) => {
    const parsed = parseServer(s)
    return !isServerProblem(parsed) && parsed.protocol === 'udp'
  })
  const timeouts = TIMEOUTS.includes(timeoutMs)
    ? TIMEOUTS
    : [...TIMEOUTS, timeoutMs].sort((a, b) => a - b)

  const setRow = (key: number, text: string) => {
    setRows((all) => all.map((r) => (r.key === key ? { ...r, text } : r)))
  }

  return (
    <EditPanel
      title={t.dns.changeServers}
      error={change.error}
      pending={change.isPending}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (choice === 'own' && local.some(Boolean)) return
        change.mutate({ servers, selection, timeoutMs }, { onSuccess: onDone })
      }}
    >
      <fieldset className={cx(styles.choices, formStyles.wide)}>
        <legend className={formStyles.label}>{t.dns.service}</legend>
        {[...u.presets, null].map((p) => {
          const value = p?.id ?? 'own'
          return (
            <div key={value} className={styles.choice}>
              <input
                type="radio"
                id={`${id}-${value}`}
                name={`${id}-service`}
                value={value}
                checked={choice === value}
                aria-describedby={`${id}-${value}-hint`}
                onChange={() => {
                  setChoice(value)
                }}
              />
              <label htmlFor={`${id}-${value}`} className={styles.choiceName}>
                {p?.name ?? t.dns.ownServers}
              </label>
              <span id={`${id}-${value}-hint`} className={cx(styles.small, styles.muted)}>
                {p ? (
                  <>
                    {t.dns.blocks[p.blocks]}.
                    {choice === value ? (
                      <>
                        {' '}
                        <span className={styles.mono}>{p.servers.join(', ')}</span>
                      </>
                    ) : null}
                  </>
                ) : (
                  t.dns.ownHint
                )}
              </span>
            </div>
          )
        })}
      </fieldset>
      {choice === 'own' ? (
        <div className={cx(styles.cardStack, formStyles.wide)}>
          {rows.map((row, i) => (
            <ServerRow
              key={row.key}
              index={i}
              text={row.text}
              error={shown(i)}
              onText={(text) => {
                setRow(row.key, text)
              }}
              onRemove={
                rows.length > 1
                  ? () => {
                      setRows((all) => all.filter((r) => r.key !== row.key))
                    }
                  : null
              }
            />
          ))}
          {rows.length < 16 ? (
            <span>
              <Button
                size="small"
                onClick={() => {
                  setRows((all) => [...all, { key: nextKey.current++, text: '' }])
                }}
              >
                {t.dns.addServer}
              </Button>
            </span>
          ) : null}
        </div>
      ) : null}
      {plain ? <p className={cx(styles.small, formStyles.wide)}>{t.dns.plainNote}</p> : null}
      <fieldset className={cx(styles.choices, formStyles.wide)}>
        <legend className={formStyles.label}>{t.dns.selection}</legend>
        {SELECTIONS.map((s) => (
          <div key={s} className={styles.choice}>
            <input
              type="radio"
              id={`${id}-${s}`}
              name={`${id}-selection`}
              value={s}
              checked={selection === s}
              aria-describedby={`${id}-${s}-hint`}
              onChange={() => {
                setSelection(s)
              }}
            />
            <label htmlFor={`${id}-${s}`} className={styles.choiceName}>
              {t.dns.selections[s]}
            </label>
            <span id={`${id}-${s}-hint`} className={cx(styles.small, styles.muted)}>
              {t.dns.selectionHints[s]}
            </span>
          </div>
        ))}
      </fieldset>
      <FormField label={t.dns.timeout} hint={t.dns.timeoutHint}>
        {(props) => (
          <select
            {...props}
            className={inputClass}
            value={timeoutMs}
            onChange={(event) => {
              setTimeoutMs(Number(event.target.value))
            }}
          >
            {timeouts.map((ms) => (
              <option key={ms} value={ms}>
                {seconds(ms)}
              </option>
            ))}
          </select>
        )}
      </FormField>
    </EditPanel>
  )
}
