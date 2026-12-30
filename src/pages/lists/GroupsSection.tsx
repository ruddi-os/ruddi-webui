// SPDX-License-Identifier: AGPL-3.0-or-later
// Groups: clients in a group use the lists and rules picked for it. The default
// group catches every client in no other group and can't be removed.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  groupsQuery,
  useCreateGroup,
  useDeleteGroup,
  useIsAdmin,
  useUpdateGroup,
} from '../../api/queries.ts'
import type { Group } from '../../api/types.ts'
import { DataTable, type DataColumn } from '../../components/DataTable.tsx'
import {
  ActionError,
  EditPanel,
  FormField,
  ReadOnlyNote,
  RemoveButton,
  RowActions,
} from '../../components/forms.tsx'
import { inputClass } from '../../components/inputClass.ts'
import { Badge, Button, Card, ErrorState, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { fieldErrors } from '../../lib/errors.ts'
import { useEditor } from '../../lib/useEditor.ts'
import styles from '../pages.module.css'

export function GroupsSection() {
  const { t, fmt } = useI18n()
  const isAdmin = useIsAdmin()
  const groups = useQuery(groupsQuery)
  const remove = useDeleteGroup()
  const editor = useEditor<Group>()

  const columns = useMemo<DataColumn<Group>[]>(() => {
    const base: DataColumn<Group>[] = [
      {
        id: 'name',
        header: t.groups.name,
        cell: (g) => (
          <span className={styles.cellStack}>
            <span>
              <strong>{g.name}</strong>{' '}
              {g.isDefault ? <Badge tone="neutral">{t.groups.default}</Badge> : null}
            </span>
            {g.description ? <span>{g.description}</span> : null}
          </span>
        ),
      },
      {
        id: 'clients',
        header: t.groups.clientsColumn,
        align: 'end',
        cell: (g) => fmt.number(g.clients),
      },
    ]
    if (!isAdmin) return base
    return [
      ...base,
      {
        id: 'actions',
        header: t.common.actions,
        align: 'end',
        cell: (g) => (
          <RowActions>
            <Button
              size="small"
              variant="ghost"
              aria-label={t.groups.edit(g.name)}
              onClick={() => {
                editor.open(g)
              }}
            >
              {t.common.edit}
            </Button>
            {g.isDefault ? null : (
              <RemoveButton
                name={g.name}
                pending={remove.isPending && remove.variables === g.id}
                onConfirm={() => {
                  remove.mutate(g.id)
                }}
              />
            )}
          </RowActions>
        ),
      },
    ]
  }, [t, fmt, isAdmin, remove, editor])

  return (
    <>
      <p className={styles.muted}>{t.groups.intro}</p>
      {isAdmin ? null : <ReadOnlyNote />}
      {editor.editing ? (
        <GroupEditor
          group={editor.editing === 'new' ? null : editor.editing}
          onDone={editor.close}
        />
      ) : null}
      <Card
        actions={
          isAdmin ? (
            <Button
              size="small"
              variant="primary"
              onClick={() => {
                editor.open('new')
              }}
            >
              {t.groups.add}
            </Button>
          ) : null
        }
        flush
      >
        <ActionError error={remove.error} />
        {groups.data ? (
          <DataTable
            columns={columns}
            rows={groups.data.items}
            getRowId={(g) => g.id}
            caption={t.groups.caption}
          />
        ) : groups.isError ? (
          <ErrorState error={groups.error} onRetry={() => void groups.refetch()} />
        ) : (
          <Loading />
        )}
      </Card>
    </>
  )
}

function GroupEditor({ group, onDone }: { group: Group | null; onDone: () => void }) {
  const { t } = useI18n()
  const create = useCreateGroup()
  const update = useUpdateGroup()
  const mutation = group ? update : create
  const [form, setForm] = useState({
    name: group?.name ?? '',
    description: group?.description ?? '',
  })
  const [checked, setChecked] = useState(false)
  const localName = form.name.trim() ? undefined : t.groups.nameRequired
  const server = fieldErrors(mutation.error)

  return (
    <EditPanel
      title={group ? t.groups.edit(group.name) : t.groups.add}
      error={mutation.error}
      pending={mutation.isPending}
      submitLabel={group ? undefined : t.common.add}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (localName) return
        const body = { name: form.name.trim(), description: form.description.trim() }
        if (group) update.mutate({ id: group.id, ...body }, { onSuccess: onDone })
        else create.mutate(body, { onSuccess: onDone })
      }}
    >
      <FormField label={t.groups.name} error={(checked ? localName : undefined) ?? server.name}>
        {(props) => (
          <input
            {...props}
            className={inputClass}
            autoComplete="off"
            required
            maxLength={64}
            value={form.name}
            onChange={(event) => {
              setForm({ ...form, name: event.target.value })
            }}
          />
        )}
      </FormField>
      <FormField label={t.groups.description} optional error={server.description}>
        {(props) => (
          <input
            {...props}
            className={inputClass}
            autoComplete="off"
            maxLength={200}
            value={form.description}
            onChange={(event) => {
              setForm({ ...form, description: event.target.value })
            }}
          />
        )}
      </FormField>
    </EditPanel>
  )
}
