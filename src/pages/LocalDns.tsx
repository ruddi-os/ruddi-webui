// SPDX-License-Identifier: AGPL-3.0-or-later
// Local DNS: records for names on your network, and conditional forwarding of
// other local zones (such as the router's own names) to another server.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  forwardersQuery,
  localRecordsQuery,
  useCreateForwarder,
  useCreateRecord,
  useDeleteForwarder,
  useDeleteRecord,
  useIsAdmin,
  useUpdateRecord,
} from '../api/queries.ts'
import type { Forwarder, LocalRecord, LocalRecordType } from '../api/types.ts'
import { DataTable, type DataColumn } from '../components/DataTable.tsx'
import {
  ActionError,
  EditPanel,
  FormField,
  ReadOnlyNote,
  RemoveButton,
  RowActions,
} from '../components/forms.tsx'
import { inputClass } from '../components/inputClass.ts'
import { Button, Card, ErrorState, Loading, PageHeader } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { cx } from '../lib/cx.ts'
import { isReservedName } from '../lib/net.ts'
import { fieldErrors } from '../lib/errors.ts'
import { useEditor } from '../lib/useEditor.ts'
import styles from './pages.module.css'

const TYPES: readonly LocalRecordType[] = ['A', 'AAAA', 'CNAME', 'MX', 'PTR', 'TXT', 'SRV']

export function LocalDnsPage() {
  const { t } = useI18n()
  const isAdmin = useIsAdmin()
  return (
    <div className={styles.stack}>
      <PageHeader title={t.localDns.title} subtitle={t.localDns.subtitle} />
      {isAdmin ? null : <ReadOnlyNote />}
      <RecordsSection isAdmin={isAdmin} />
      <ForwardersSection isAdmin={isAdmin} />
    </div>
  )
}

function RecordsSection({ isAdmin }: { isAdmin: boolean }) {
  const { t, fmt } = useI18n()
  const records = useQuery(localRecordsQuery)
  const remove = useDeleteRecord()
  const editor = useEditor<LocalRecord>()

  const columns = useMemo<DataColumn<LocalRecord>[]>(() => {
    const base: DataColumn<LocalRecord>[] = [
      {
        id: 'name',
        header: t.localDns.columns.name,
        cell: (r) => (
          <span className={styles.cellStack}>
            <span className={cx(styles.mono, styles.nameCell)}>{r.name}</span>
            {r.comment ? <span>{r.comment}</span> : null}
          </span>
        ),
      },
      { id: 'type', header: t.localDns.columns.type, cell: (r) => r.type },
      {
        id: 'value',
        header: t.localDns.columns.value,
        cell: (r) => <span className={styles.mono}>{r.value}</span>,
      },
      {
        id: 'ttl',
        header: t.localDns.columns.ttl,
        align: 'end',
        priority: 'low',
        cell: (r) => fmt.number(r.ttl),
      },
    ]
    if (!isAdmin) return base
    return [
      ...base,
      {
        id: 'actions',
        header: t.common.actions,
        align: 'end',
        cell: (r) => (
          <RowActions>
            <Button
              size="small"
              variant="ghost"
              aria-label={t.localDns.editRecord(`${r.name} ${r.type}`)}
              onClick={() => {
                editor.open(r)
              }}
            >
              {t.common.edit}
            </Button>
            <RemoveButton
              name={`${r.name} ${r.type}`}
              pending={remove.isPending && remove.variables === r.id}
              onConfirm={() => {
                remove.mutate(r.id)
              }}
            />
          </RowActions>
        ),
      },
    ]
  }, [t, fmt, isAdmin, remove, editor])

  return (
    <>
      {editor.editing ? (
        <RecordEditor
          record={editor.editing === 'new' ? null : editor.editing}
          onDone={editor.close}
        />
      ) : null}
      <Card
        title={t.localDns.records}
        actions={
          isAdmin ? (
            <Button
              size="small"
              variant="primary"
              onClick={() => {
                editor.open('new')
              }}
            >
              {t.localDns.addRecord}
            </Button>
          ) : null
        }
        flush
      >
        {records.data ? (
          <p className={cx(styles.muted, styles.small, styles.cardNote)}>
            {t.localDns.recordsIntro(records.data.localDomain)}
          </p>
        ) : null}
        <ActionError error={remove.error} />
        {records.data ? (
          <DataTable
            columns={columns}
            rows={records.data.items}
            getRowId={(r) => r.id}
            caption={t.localDns.records}
            empty={t.localDns.noRecords}
          />
        ) : records.isError ? (
          <ErrorState error={records.error} onRetry={() => void records.refetch()} />
        ) : (
          <Loading />
        )}
      </Card>
    </>
  )
}

function RecordEditor({ record, onDone }: { record: LocalRecord | null; onDone: () => void }) {
  const { t } = useI18n()
  const create = useCreateRecord()
  const update = useUpdateRecord()
  const mutation = record ? update : create
  const [form, setForm] = useState({
    name: record?.name ?? '',
    type: record?.type ?? 'A',
    value: record?.value ?? '',
    ttl: String(record?.ttl ?? 300),
    comment: record?.comment ?? '',
  })
  const [checked, setChecked] = useState(false)
  const ttl = Number(form.ttl)
  const local = {
    name: form.name.trim() ? undefined : t.localDns.needName,
    value: form.value.trim() ? undefined : t.localDns.needValue,
    ttl: Number.isInteger(ttl) && ttl >= 0 && ttl <= 86400 ? undefined : t.localDns.badTtl,
  }
  const server = fieldErrors(mutation.error)
  const shown = (field: keyof typeof local) => (checked ? local[field] : undefined) ?? server[field]

  return (
    <EditPanel
      title={record ? t.localDns.editRecord(record.name) : t.localDns.addRecord}
      error={mutation.error}
      pending={mutation.isPending}
      submitLabel={record ? undefined : t.common.add}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (local.name ?? local.value ?? local.ttl) return
        const body = {
          name: form.name.trim(),
          type: form.type,
          value: form.value.trim(),
          ttl,
          comment: form.comment.trim(),
        }
        if (record) update.mutate({ id: record.id, ...body }, { onSuccess: onDone })
        else create.mutate(body, { onSuccess: onDone })
      }}
    >
      <FormField label={t.localDns.name} hint={t.localDns.nameHint} error={shown('name')}>
        {(props) => (
          <input
            {...props}
            className={cx(inputClass, styles.mono)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={253}
            value={form.name}
            onChange={(event) => {
              setForm({ ...form, name: event.target.value })
            }}
          />
        )}
      </FormField>
      <FormField label={t.localDns.type} error={server.type}>
        {(props) => (
          <select
            {...props}
            className={inputClass}
            value={form.type}
            onChange={(event) => {
              setForm({ ...form, type: event.target.value as LocalRecordType })
            }}
          >
            {TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        )}
      </FormField>
      <FormField
        label={t.localDns.value}
        hint={t.localDns.valueHint[form.type]}
        error={shown('value')}
      >
        {(props) => (
          <input
            {...props}
            className={cx(inputClass, styles.mono)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={form.type === 'TXT' ? 1024 : 300}
            value={form.value}
            onChange={(event) => {
              setForm({ ...form, value: event.target.value })
            }}
          />
        )}
      </FormField>
      <FormField label={t.localDns.ttl} error={shown('ttl')}>
        {(props) => (
          <input
            {...props}
            className={inputClass}
            type="number"
            inputMode="numeric"
            min={0}
            max={86400}
            step={1}
            required
            value={form.ttl}
            onChange={(event) => {
              setForm({ ...form, ttl: event.target.value })
            }}
          />
        )}
      </FormField>
      <FormField label={t.common.comment} optional error={server.comment}>
        {(props) => (
          <input
            {...props}
            className={inputClass}
            autoComplete="off"
            maxLength={200}
            value={form.comment}
            onChange={(event) => {
              setForm({ ...form, comment: event.target.value })
            }}
          />
        )}
      </FormField>
    </EditPanel>
  )
}

function ForwardersSection({ isAdmin }: { isAdmin: boolean }) {
  const { t } = useI18n()
  const forwarders = useQuery(forwardersQuery)
  const remove = useDeleteForwarder()
  const editor = useEditor<Forwarder>()

  const columns = useMemo<DataColumn<Forwarder>[]>(() => {
    const base: DataColumn<Forwarder>[] = [
      {
        id: 'zone',
        header: t.localDns.zone,
        cell: (f) => (
          <span className={styles.cellStack}>
            <span className={cx(styles.mono, styles.nameCell)}>{f.zone}</span>
            {f.comment ? <span>{f.comment}</span> : null}
          </span>
        ),
      },
      {
        id: 'servers',
        header: t.localDns.servers,
        cell: (f) => <span className={styles.mono}>{f.servers.join(', ')}</span>,
      },
    ]
    if (!isAdmin) return base
    return [
      ...base,
      {
        id: 'actions',
        header: t.common.actions,
        align: 'end',
        cell: (f) => (
          <RowActions>
            <RemoveButton
              name={f.zone}
              pending={remove.isPending && remove.variables === f.id}
              onConfirm={() => {
                remove.mutate(f.id)
              }}
            />
          </RowActions>
        ),
      },
    ]
  }, [t, isAdmin, remove])

  return (
    <>
      {editor.editing ? <ForwarderEditor onDone={editor.close} /> : null}
      <Card
        title={t.localDns.forwarders}
        actions={
          isAdmin ? (
            <Button
              size="small"
              variant="primary"
              onClick={() => {
                editor.open('new')
              }}
            >
              {t.localDns.addForwarder}
            </Button>
          ) : null
        }
        flush
      >
        <p className={cx(styles.muted, styles.small, styles.cardNote)}>
          {t.localDns.forwardersIntro}
        </p>
        <ActionError error={remove.error} />
        {forwarders.data ? (
          <DataTable
            columns={columns}
            rows={forwarders.data.items}
            getRowId={(f) => f.id}
            caption={t.localDns.forwarders}
            empty={t.localDns.noForwarders}
          />
        ) : forwarders.isError ? (
          <ErrorState error={forwarders.error} onRetry={() => void forwarders.refetch()} />
        ) : (
          <Loading />
        )}
      </Card>
    </>
  )
}

function ForwarderEditor({ onDone }: { onDone: () => void }) {
  const { t } = useI18n()
  const create = useCreateForwarder()
  const [form, setForm] = useState({ zone: '', servers: '', comment: '' })
  const [checked, setChecked] = useState(false)
  const servers = form.servers.split(/[\s,]+/).filter(Boolean)
  const local = {
    zone: !form.zone.trim()
      ? t.localDns.needZone
      : isReservedName(form.zone)
        ? t.dns.reservedDomain
        : undefined,
    servers: servers.length ? undefined : t.localDns.needServers,
  }
  const server = fieldErrors(create.error)
  const shown = (field: keyof typeof local) => (checked ? local[field] : undefined) ?? server[field]

  return (
    <EditPanel
      title={t.localDns.addForwarder}
      error={create.error}
      pending={create.isPending}
      submitLabel={t.common.add}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (local.zone ?? local.servers) return
        create.mutate(
          { zone: form.zone.trim(), servers, comment: form.comment.trim() },
          { onSuccess: onDone },
        )
      }}
    >
      <FormField label={t.localDns.zone} hint={t.localDns.zoneHint} error={shown('zone')}>
        {(props) => (
          <input
            {...props}
            className={cx(inputClass, styles.mono)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={253}
            value={form.zone}
            onChange={(event) => {
              setForm({ ...form, zone: event.target.value })
            }}
          />
        )}
      </FormField>
      <FormField label={t.localDns.servers} hint={t.localDns.serversHint} error={shown('servers')}>
        {(props) => (
          <input
            {...props}
            className={cx(inputClass, styles.mono)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={200}
            value={form.servers}
            onChange={(event) => {
              setForm({ ...form, servers: event.target.value })
            }}
          />
        )}
      </FormField>
      <FormField label={t.common.comment} optional error={server.comment}>
        {(props) => (
          <input
            {...props}
            className={inputClass}
            autoComplete="off"
            maxLength={200}
            value={form.comment}
            onChange={(event) => {
              setForm({ ...form, comment: event.target.value })
            }}
          />
        )}
      </FormField>
    </EditPanel>
  )
}
