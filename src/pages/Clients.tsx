// SPDX-License-Identifier: AGPL-3.0-or-later
// Clients and devices: everything that has asked RuDDI something, with a name an
// admin can set and the groups that decide which lists and rules apply to it.
import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { clientsQuery, groupsQuery, useIsAdmin, useUpdateClient } from '../api/queries.ts'
import type { Client, Group } from '../api/types.ts'
import { DataTable, type DataColumn } from '../components/DataTable.tsx'
import {
  EditPanel,
  FormField,
  GroupPicker,
  ReadOnlyNote,
  RowActions,
} from '../components/forms.tsx'
import { inputClass } from '../components/inputClass.ts'
import { Badge, Button, Card, ErrorState, Loading, PageHeader } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { cx } from '../lib/cx.ts'
import { fieldErrors } from '../lib/errors.ts'
import { groupNames } from '../lib/groups.ts'
import { useEditor } from '../lib/useEditor.ts'
import styles from './pages.module.css'

const displayName = (c: Client) => c.name ?? c.hostname ?? c.ip

export function ClientsPage() {
  const { t, fmt } = useI18n()
  const isAdmin = useIsAdmin()
  const clients = useQuery(clientsQuery)
  const groups = useQuery(groupsQuery)
  const editor = useEditor<Client>()
  const groupItems = useMemo(() => groups.data?.items ?? [], [groups.data])

  const columns = useMemo<DataColumn<Client>[]>(() => {
    const base: DataColumn<Client>[] = [
      {
        id: 'client',
        header: t.clients.columns.client,
        cell: (c) => (
          <span className={styles.cellStack}>
            <Link
              to="/queries"
              search={{ client: c.ip }}
              className={cx(styles.cellLink, styles.nameCell)}
              title={t.clients.showQueries(displayName(c))}
            >
              <strong>{displayName(c)}</strong>
            </Link>
            {c.dhcp ? (
              <span>
                <Badge tone="patina">
                  {c.dhcp === 'fixed' ? t.clients.dhcpFixed : t.clients.dhcpLease}
                </Badge>
              </span>
            ) : null}
            <span className={styles.mono}>
              {c.ip}
              {c.mac ? (
                <>
                  <br />
                  {c.mac}
                </>
              ) : null}
            </span>
          </span>
        ),
      },
      {
        id: 'vendor',
        header: t.clients.columns.vendor,
        priority: 'low',
        cell: (c) =>
          c.randomMac ? (
            <span title={t.clients.randomMacHint}>{t.clients.randomMac}</span>
          ) : (
            (c.vendor ?? '–')
          ),
      },
      {
        id: 'groups',
        header: t.lists.columns.groups,
        cell: (c) => groupNames(c.groups, groupItems),
      },
      {
        id: 'queries',
        header: t.clients.columns.queries,
        align: 'end',
        cell: (c) => fmt.number(c.queries24h),
      },
      {
        id: 'blocked',
        header: t.clients.columns.blocked,
        align: 'end',
        priority: 'low',
        cell: (c) => fmt.number(c.blocked24h),
      },
      {
        id: 'lastSeen',
        header: t.clients.columns.lastSeen,
        priority: 'low',
        cell: (c) => (
          <time dateTime={c.lastSeen} title={fmt.dateTime(c.lastSeen)}>
            {fmt.relative(c.lastSeen)}
          </time>
        ),
      },
    ]
    if (!isAdmin) return base
    return [
      ...base,
      {
        id: 'actions',
        header: t.common.actions,
        align: 'end',
        cell: (c) => (
          <RowActions>
            <Button
              size="small"
              variant="ghost"
              aria-label={t.clients.edit(displayName(c))}
              onClick={() => {
                editor.open(c)
              }}
            >
              {t.common.edit}
            </Button>
          </RowActions>
        ),
      },
    ]
  }, [t, fmt, isAdmin, groupItems, editor])

  return (
    <div className={styles.stack}>
      <PageHeader title={t.clients.title} subtitle={t.clients.subtitle} />
      {isAdmin ? null : <ReadOnlyNote />}
      {editor.editing && editor.editing !== 'new' ? (
        <ClientEditor client={editor.editing} groups={groupItems} onDone={editor.close} />
      ) : null}
      <Card flush>
        {clients.data ? (
          <DataTable
            columns={columns}
            rows={clients.data.items}
            getRowId={(c) => c.id}
            caption={t.clients.caption}
            empty={t.clients.empty}
          />
        ) : clients.isError ? (
          <ErrorState error={clients.error} onRetry={() => void clients.refetch()} />
        ) : (
          <Loading />
        )}
      </Card>
    </div>
  )
}

function ClientEditor({
  client,
  groups,
  onDone,
}: {
  client: Client
  groups: readonly Group[]
  onDone: () => void
}) {
  const { t } = useI18n()
  const update = useUpdateClient()
  const [form, setForm] = useState({ name: client.name ?? '', groups: client.groups })
  const [checked, setChecked] = useState(false)
  const localGroups = form.groups.length ? undefined : t.lists.needGroup
  const server = fieldErrors(update.error)

  return (
    <EditPanel
      title={t.clients.edit(displayName(client))}
      error={update.error}
      pending={update.isPending}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (localGroups) return
        const name = form.name.trim()
        update.mutate(
          { id: client.id, name: name || null, groups: form.groups },
          { onSuccess: onDone },
        )
      }}
    >
      <FormField
        label={t.clients.name}
        hint={t.clients.nameHint(client.hostname ?? '')}
        optional
        error={server.name}
      >
        {(props) => (
          <input
            {...props}
            className={inputClass}
            autoComplete="off"
            maxLength={64}
            value={form.name}
            onChange={(event) => {
              setForm({ ...form, name: event.target.value })
            }}
          />
        )}
      </FormField>
      <GroupPicker
        groups={groups}
        value={form.groups}
        error={(checked ? localGroups : undefined) ?? server.groups}
        onChange={(value) => {
          setForm({ ...form, groups: value })
        }}
      />
    </EditPanel>
  )
}
