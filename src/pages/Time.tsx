// SPDX-License-Identifier: AGPL-3.0-or-later
// Time: the device's clock and whether a time server has confirmed it, its time
// zone, the servers, and setting the clock by hand when no server answers.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  timeQuery,
  timeZonesQuery,
  useChangeTime,
  useIsAdmin,
  useSetClock,
} from '../api/queries.ts'
import type { ClockState, TimeSettings, TimeSource } from '../api/types.ts'
import { DataTable, type DataColumn } from '../components/DataTable.tsx'
import { ActionError, EditPanel, FormField, ReadOnlyNote } from '../components/forms.tsx'
import formStyles from '../components/forms.module.css'
import { inputClass } from '../components/inputClass.ts'
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Facts,
  Loading,
  PageHeader,
  type Tone,
} from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { cx } from '../lib/cx.ts'
import { joinList, splitList } from '../lib/dhcp.ts'
import { fieldErrors } from '../lib/errors.ts'
import { deviceTime, localInputValue } from '../lib/time.ts'
import { useEditor } from '../lib/useEditor.ts'
import { useNow } from '../lib/useNow.ts'
import styles from './pages.module.css'

const stateTone: Record<ClockState, Tone> = {
  synced: 'good',
  restored: 'warning',
  unsynced: 'critical',
}

export function TimePage() {
  const { t } = useI18n()
  const isAdmin = useIsAdmin()
  const time = useQuery(timeQuery)
  const zoneEditor = useEditor<true>()
  const serverEditor = useEditor<true>()
  const d = time.data

  return (
    <div className={styles.stack}>
      <PageHeader title={t.time.title} subtitle={t.time.subtitle} />
      {isAdmin ? null : <ReadOnlyNote />}
      {d ? (
        <>
          {zoneEditor.editing ? (
            <ZoneEditor time={d} onDone={zoneEditor.close} />
          ) : (
            <ClockCard
              time={d}
              updatedAt={time.dataUpdatedAt}
              isAdmin={isAdmin}
              onChange={() => {
                zoneEditor.open(true)
              }}
            />
          )}
          {isAdmin && d.state !== 'synced' ? <SetClockCard /> : null}
          {serverEditor.editing ? (
            <ServersEditor time={d} onDone={serverEditor.close} />
          ) : (
            <ServersCard
              time={d}
              isAdmin={isAdmin}
              onChange={() => {
                serverEditor.open(true)
              }}
            />
          )}
        </>
      ) : time.isError ? (
        <Card>
          <ErrorState error={time.error} onRetry={() => void time.refetch()} />
        </Card>
      ) : (
        <Loading />
      )}
    </div>
  )
}

function ClockCard({
  time: d,
  updatedAt,
  isAdmin,
  onChange,
}: {
  time: TimeSettings
  updatedAt: number
  isAdmin: boolean
  onChange: () => void
}) {
  const { t, fmt, locale } = useI18n()
  // The device's time, moved on by the seconds since it was read.
  const now = useNow(1000)
  const shown = deviceTime(d.now, d.timeZone, locale, now - updatedAt)
  return (
    <Card
      title={t.time.clockTitle}
      actions={
        isAdmin ? (
          <Button onClick={onChange} aria-label={t.time.changeZone}>
            {t.time.change}
          </Button>
        ) : undefined
      }
    >
      <Facts
        items={[
          [
            t.time.now,
            <span key="now" className={styles.nowrap}>
              {shown}
            </span>,
          ],
          [
            t.time.state,
            <span key="state" className={styles.lines}>
              <span>
                <Badge tone={stateTone[d.state]}>{t.time.states[d.state]}</Badge>
              </span>
              <span className={cx(styles.small, styles.muted)}>{t.time.stateHints[d.state]}</span>
            </span>,
          ],
          [t.time.offset, d.offsetMs === null ? t.time.notKnown : fmt.ms(d.offsetMs)],
          [t.time.timeZone, d.timeZone],
        ]}
      />
    </Card>
  )
}

function ZoneEditor({ time, onDone }: { time: TimeSettings; onDone: () => void }) {
  const { t } = useI18n()
  const change = useChangeTime()
  const zones = useQuery(timeZonesQuery)
  const [zone, setZone] = useState(time.timeZone)
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const items = zones.data?.items ?? [time.timeZone]
  return (
    <EditPanel
      title={t.time.changeZone}
      error={change.error}
      pending={change.isPending}
      onCancel={onDone}
      onSubmit={() => {
        change.mutate({ timeZone: zone }, { onSuccess: onDone })
      }}
    >
      <FormField
        label={t.time.timeZone}
        hint={browserZone ? t.time.timeZoneHint(browserZone) : undefined}
        error={fieldErrors(change.error).timeZone}
      >
        {(props) => (
          <select
            {...props}
            className={inputClass}
            value={zone}
            onChange={(event) => {
              setZone(event.target.value)
            }}
          >
            {(items.includes(zone) ? items : [zone, ...items]).map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        )}
      </FormField>
    </EditPanel>
  )
}

/** Only while no time server has confirmed the clock: the device refuses it otherwise. */
function SetClockCard() {
  const { t } = useI18n()
  const set = useSetClock()
  const [value, setValue] = useState(() => localInputValue(new Date()))
  const [checked, setChecked] = useState(false)
  const parsed = value ? new Date(value) : null
  const valid = parsed !== null && !Number.isNaN(parsed.getTime())
  return (
    <Card title={t.time.setTitle}>
      <form
        className={styles.cardStack}
        aria-label={t.time.setTitle}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          setChecked(true)
          if (valid) set.mutate(parsed.toISOString())
        }}
      >
        <p className={styles.stepsIntro}>{t.time.setHint}</p>
        <div className={formStyles.panelFields}>
          <FormField
            label={t.time.setTime}
            hint={t.time.setTimeHint}
            error={checked && !valid ? t.time.needTime : fieldErrors(set.error).time}
          >
            {(props) => (
              <input
                {...props}
                type="datetime-local"
                step={1}
                className={inputClass}
                value={value}
                onChange={(event) => {
                  setValue(event.target.value)
                }}
              />
            )}
          </FormField>
        </div>
        <div className={formStyles.panelActions}>
          <Button type="submit" variant="primary" disabled={set.isPending}>
            {t.time.setSubmit}
          </Button>
          <Button
            disabled={set.isPending}
            onClick={() => {
              set.mutate(new Date().toISOString())
            }}
          >
            {t.time.useComputer}
          </Button>
        </div>
        <ActionError error={set.error} />
      </form>
    </Card>
  )
}

function ServersCard({
  time: d,
  isAdmin,
  onChange,
}: {
  time: TimeSettings
  isAdmin: boolean
  onChange: () => void
}) {
  const { t, fmt } = useI18n()
  const columns = useMemo<DataColumn<TimeSource>[]>(
    () => [
      {
        id: 'server',
        header: t.time.server,
        cell: (s) => <span className={styles.mono}>{s.server}</span>,
      },
      {
        id: 'state',
        header: t.time.state,
        cell: (s) => (
          <Badge tone={s.answering ? 'good' : 'critical'}>
            {s.answering ? t.time.answering : t.time.notAnswering}
          </Badge>
        ),
      },
      {
        id: 'offset',
        header: t.time.offset,
        align: 'end',
        cell: (s) => (s.offsetMs === null ? null : fmt.ms(s.offsetMs)),
      },
      {
        id: 'delay',
        header: t.time.delay,
        align: 'end',
        priority: 'low',
        cell: (s) => (s.delayMs === null ? null : fmt.ms(s.delayMs)),
      },
      {
        id: 'last',
        header: t.time.lastAnswer,
        priority: 'low',
        cell: (s) => (s.lastAnswer ? fmt.relative(s.lastAnswer) : t.common.never),
      },
    ],
    [t, fmt],
  )
  return (
    <Card
      title={t.time.serversTitle}
      actions={
        isAdmin ? (
          <Button onClick={onChange} aria-label={t.time.changeServers}>
            {t.time.change}
          </Button>
        ) : undefined
      }
    >
      <div className={styles.cardStack}>
        <Facts
          items={[
            [
              t.time.servers,
              <span key="servers">
                <span className={styles.mono}>{joinList(d.servers)}</span>{' '}
                {d.isDefault ? <Badge tone="patina">{t.time.defaultBadge}</Badge> : null}
              </span>,
            ],
            [t.time.serveLan, d.serveLan ? t.common.yes : t.common.no],
          ]}
        />
        {d.sources ? (
          <DataTable
            columns={columns}
            rows={d.sources}
            getRowId={(s) => s.server}
            caption={t.time.serversTitle}
          />
        ) : (
          <p role="status" className={styles.muted}>
            {t.time.restarting}
          </p>
        )}
      </div>
    </Card>
  )
}

function ServersEditor({ time, onDone }: { time: TimeSettings; onDone: () => void }) {
  const { t } = useI18n()
  const change = useChangeTime()
  const [servers, setServers] = useState(joinList(time.servers))
  const [serveLan, setServeLan] = useState(time.serveLan)
  const [checked, setChecked] = useState(false)
  const list = splitList(servers)
  const local = list.length < 1 || list.length > 8 ? t.time.needServers : undefined
  const sent = fieldErrors(change.error)
  return (
    <EditPanel
      title={t.time.changeServers}
      error={change.error}
      pending={change.isPending}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (local) return
        change.mutate({ servers: list, serveLan }, { onSuccess: onDone })
      }}
    >
      <div className={formStyles.wide}>
        <FormField
          label={t.time.servers}
          hint={t.time.serversHint}
          error={(checked ? local : undefined) ?? sent.servers}
        >
          {(props) => (
            <input
              {...props}
              className={cx(inputClass, styles.mono)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={servers}
              onChange={(event) => {
                setServers(event.target.value)
              }}
            />
          )}
        </FormField>
      </div>
      <div className={cx(styles.checks, formStyles.wide)}>
        <label className={formStyles.check}>
          <input
            type="checkbox"
            checked={serveLan}
            onChange={(event) => {
              setServeLan(event.target.checked)
            }}
          />
          {t.time.serveLan}
        </label>
        <span className={cx(styles.small, styles.muted)}>{t.time.serveLanHint}</span>
      </div>
    </EditPanel>
  )
}
