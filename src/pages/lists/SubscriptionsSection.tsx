// SPDX-License-Identifier: AGPL-3.0-or-later
// List subscriptions: add, edit, switch off, remove, and update all now.
import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  groupsQuery,
  listsQuery,
  useCreateList,
  useDeleteList,
  useIsAdmin,
  useRefreshLists,
  useUpdateList,
} from '../../api/queries.ts'
import type { Group, ListKind, ListSubscription } from '../../api/types.ts'
import { DataTable, type DataColumn } from '../../components/DataTable.tsx'
import {
  ActionError,
  EditPanel,
  FormField,
  GroupPicker,
  ReadOnlyNote,
  RemoveButton,
  RowActions,
  Switch,
} from '../../components/forms.tsx'
import { inputClass } from '../../components/inputClass.ts'
import { Badge, Button, Card, ErrorState, Loading, type Tone } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { cx } from '../../lib/cx.ts'
import { fieldErrors } from '../../lib/errors.ts'
import { groupNames } from '../../lib/groups.ts'
import { useEditor } from '../../lib/useEditor.ts'
import styles from '../pages.module.css'
import { CatalogPicker } from './CatalogPicker.tsx'

const healthTone: Record<ListSubscription['health']['state'], Tone> = {
  ok: 'good',
  stale: 'warning',
  error: 'critical',
  pending: 'neutral',
}

export function SubscriptionsSection() {
  const { t, fmt } = useI18n()
  const isAdmin = useIsAdmin()
  const lists = useQuery(listsQuery)
  const groups = useQuery(groupsQuery)
  const update = useUpdateList()
  const remove = useDeleteList()
  const refresh = useRefreshLists()
  const editor = useEditor<ListSubscription>()
  const [picking, setPicking] = useState(false)
  const pickButton = useRef<HTMLButtonElement>(null)
  const groupItems = useMemo(() => groups.data?.items ?? [], [groups.data])

  const columns = useMemo<DataColumn<ListSubscription>[]>(() => {
    const base: DataColumn<ListSubscription>[] = [
      {
        id: 'name',
        header: t.lists.columns.name,
        cell: (l) => (
          <span className={styles.cellStack}>
            <strong>{l.name}</strong>
            <span className={cx(styles.truncate, styles.urlCell, styles.mono)} title={l.url}>
              {l.url}
            </span>
            <span>
              <Link to="/queries" search={{ list: l.id }} aria-label={t.lists.queriesOf(l.name)}>
                {t.lists.queries}
              </Link>
            </span>
          </span>
        ),
      },
      {
        id: 'kind',
        header: t.lists.columns.kind,
        cell: (l) =>
          l.enabled ? (
            <Badge tone={l.kind === 'block' ? 'blocked' : 'patina'}>{t.lists.kinds[l.kind]}</Badge>
          ) : (
            <Badge tone="neutral">{t.lists.off}</Badge>
          ),
      },
      {
        id: 'entries',
        header: t.lists.columns.entries,
        align: 'end',
        cell: (l) => fmt.number(l.health.entries),
      },
      {
        id: 'groups',
        header: t.lists.columns.groups,
        priority: 'low',
        cell: (l) => groupNames(l.groups, groupItems),
      },
      {
        id: 'health',
        header: t.lists.columns.health,
        cell: (l) => (
          <span className={styles.cellStack}>
            <span>
              <Badge tone={healthTone[l.health.state]}>{t.lists.health[l.health.state]}</Badge>
            </span>
            {l.health.lastError ? (
              <span>{l.health.lastError}</span>
            ) : l.health.invalidLines > 0 ? (
              <span>
                {t.lists.invalidLines(l.health.invalidLines, fmt.number(l.health.invalidLines))}
              </span>
            ) : l.health.lastSuccess ? (
              <span>
                <time dateTime={l.health.lastSuccess} title={fmt.dateTime(l.health.lastSuccess)}>
                  {t.lists.updatedWhen(fmt.relative(l.health.lastSuccess))}
                </time>
              </span>
            ) : null}
          </span>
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
        cell: (l) => (
          <RowActions>
            <Switch
              label={t.lists.use(l.name)}
              checked={l.enabled}
              disabled={update.isPending && update.variables.id === l.id}
              onChange={(enabled) => {
                update.mutate({ id: l.id, enabled })
              }}
            />
            <Button
              size="small"
              variant="ghost"
              aria-label={t.lists.edit(l.name)}
              onClick={() => {
                editor.open(l)
              }}
            >
              {t.common.edit}
            </Button>
            <RemoveButton
              name={l.name}
              pending={remove.isPending && remove.variables === l.id}
              onConfirm={() => {
                remove.mutate(l.id)
              }}
            />
          </RowActions>
        ),
      },
    ]
  }, [t, fmt, isAdmin, groupItems, update, remove, editor])

  return (
    <>
      {isAdmin ? null : <ReadOnlyNote />}
      {lists.data?.tooLarge ? (
        <div className={styles.warningBox} role="alert">
          <p>{t.lists.tooLarge}</p>
          <p className={styles.muted}>{lists.data.tooLarge}</p>
        </div>
      ) : null}
      {picking ? (
        <CatalogPicker
          onDone={() => {
            setPicking(false)
            pickButton.current?.focus()
          }}
        />
      ) : null}
      {editor.editing ? (
        <ListEditor
          list={editor.editing === 'new' ? null : editor.editing}
          groups={groupItems}
          onDone={editor.close}
        />
      ) : null}
      <Card
        actions={
          isAdmin ? (
            <RowActions>
              <Button
                size="small"
                disabled={refresh.isPending}
                onClick={() => {
                  refresh.mutate()
                }}
              >
                {refresh.isPending ? t.lists.refreshing : t.lists.refresh}
              </Button>
              <Button
                ref={pickButton}
                size="small"
                aria-expanded={picking}
                onClick={() => {
                  editor.dismiss()
                  setPicking(!picking)
                }}
              >
                {t.catalog.pick}
              </Button>
              <Button
                size="small"
                variant="primary"
                onClick={() => {
                  setPicking(false)
                  editor.open('new')
                }}
              >
                {t.lists.add}
              </Button>
            </RowActions>
          ) : null
        }
        flush
      >
        <ActionError error={update.error ?? remove.error ?? refresh.error} />
        {refresh.isSuccess ? (
          <p className="sr-only" role="status">
            {t.lists.refreshStarted}
          </p>
        ) : null}
        {lists.data ? (
          <DataTable
            columns={columns}
            rows={lists.data.items}
            getRowId={(l) => l.id}
            caption={t.lists.caption}
            empty={t.lists.empty}
          />
        ) : lists.isError ? (
          <ErrorState error={lists.error} onRetry={() => void lists.refetch()} />
        ) : (
          <Loading />
        )}
      </Card>
    </>
  )
}

function ListEditor({
  list,
  groups,
  onDone,
}: {
  list: ListSubscription | null
  groups: readonly Group[]
  onDone: () => void
}) {
  const { t } = useI18n()
  const create = useCreateList()
  const update = useUpdateList()
  const mutation = list ? update : create
  const defaultGroup = groups.find((g) => g.isDefault)?.id
  const [form, setForm] = useState({
    url: list?.url ?? '',
    name: list?.name ?? '',
    kind: list?.kind ?? 'block',
    groups: list?.groups ?? (defaultGroup ? [defaultGroup] : []),
  })
  const [checked, setChecked] = useState(false)
  const local = {
    url: list || /^https?:\/\/\S+$/i.test(form.url.trim()) ? undefined : t.lists.badUrl,
    groups: form.groups.length ? undefined : t.lists.needGroup,
  }
  const server = fieldErrors(mutation.error)
  const shown = (field: 'url' | 'groups') => (checked ? local[field] : undefined) ?? server[field]

  return (
    <EditPanel
      title={list ? t.lists.edit(list.name) : t.lists.add}
      error={mutation.error}
      pending={mutation.isPending}
      submitLabel={list ? undefined : t.common.add}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (local.url ?? local.groups) return
        const name = form.name.trim()
        if (list) {
          update.mutate(
            { id: list.id, name: name || list.name, kind: form.kind, groups: form.groups },
            { onSuccess: onDone },
          )
        } else {
          create.mutate(
            {
              url: form.url.trim(),
              kind: form.kind,
              groups: form.groups,
              ...(name ? { name } : {}),
            },
            { onSuccess: onDone },
          )
        }
      }}
    >
      {list ? null : (
        <FormField label={t.lists.url} hint={t.lists.urlHint} error={shown('url')}>
          {(props) => (
            <input
              {...props}
              className={inputClass}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              required
              maxLength={2048}
              value={form.url}
              onChange={(event) => {
                setForm({ ...form, url: event.target.value })
              }}
            />
          )}
        </FormField>
      )}
      <FormField
        label={t.lists.name}
        hint={list ? undefined : t.lists.nameHint}
        optional={!list}
        error={server.name}
      >
        {(props) => (
          <input
            {...props}
            className={inputClass}
            autoComplete="off"
            maxLength={100}
            value={form.name}
            onChange={(event) => {
              setForm({ ...form, name: event.target.value })
            }}
          />
        )}
      </FormField>
      <FormField label={t.lists.kind} error={server.kind}>
        {(props) => (
          <select
            {...props}
            className={inputClass}
            value={form.kind}
            onChange={(event) => {
              setForm({ ...form, kind: event.target.value as ListKind })
            }}
          >
            <option value="block">{t.lists.kinds.block}</option>
            <option value="allow">{t.lists.kinds.allow}</option>
          </select>
        )}
      </FormField>
      <GroupPicker
        groups={groups}
        value={form.groups}
        hint={t.lists.groupsHint}
        error={shown('groups')}
        onChange={(value) => {
          setForm({ ...form, groups: value })
        }}
      />
    </EditPanel>
  )
}
