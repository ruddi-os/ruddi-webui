// SPDX-License-Identifier: AGPL-3.0-or-later
// Your own allow and block rules: exact names, names with everything under them,
// or regular expressions, each for chosen groups.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  groupsQuery,
  rulesQuery,
  useCreateRule,
  useDeleteRule,
  useIsAdmin,
  useUpdateRule,
} from '../../api/queries.ts'
import type { DomainRule, Group, RuleAction, RuleMatch } from '../../api/types.ts'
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
import { Badge, Button, Card, ErrorState, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { cx } from '../../lib/cx.ts'
import { fieldErrors } from '../../lib/errors.ts'
import { groupNames } from '../../lib/groups.ts'
import { useEditor } from '../../lib/useEditor.ts'
import styles from '../pages.module.css'

// A host name: labels of letters, digits and hyphens, at most 253 characters.
const DOMAIN =
  /^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)*[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.?$/i

export function RulesSection() {
  const { t, fmt } = useI18n()
  const isAdmin = useIsAdmin()
  const rules = useQuery(rulesQuery)
  const groups = useQuery(groupsQuery)
  const update = useUpdateRule()
  const remove = useDeleteRule()
  const editor = useEditor<DomainRule>()
  const groupItems = useMemo(() => groups.data?.items ?? [], [groups.data])

  const columns = useMemo<DataColumn<DomainRule>[]>(() => {
    const base: DataColumn<DomainRule>[] = [
      {
        id: 'rule',
        header: t.rules.columns.rule,
        cell: (r) => (
          <span className={styles.cellStack}>
            <span className={cx(styles.mono, styles.domainCell)}>{r.value}</span>
            <span>
              {t.rules.matchShort[r.match]}
              {r.comment ? ` · ${r.comment}` : ''}
            </span>
          </span>
        ),
      },
      {
        id: 'action',
        header: t.rules.columns.action,
        cell: (r) =>
          r.enabled ? (
            <Badge tone={r.action === 'block' ? 'blocked' : 'patina'}>
              {t.rules.actions[r.action]}
            </Badge>
          ) : (
            <Badge tone="neutral">{t.lists.off}</Badge>
          ),
      },
      {
        id: 'groups',
        header: t.lists.columns.groups,
        priority: 'low',
        cell: (r) => groupNames(r.groups, groupItems),
      },
      {
        id: 'hits',
        header: t.rules.columns.hits,
        align: 'end',
        priority: 'low',
        cell: (r) => fmt.number(r.hits24h),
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
            <Switch
              label={t.rules.use(r.value)}
              checked={r.enabled}
              disabled={update.isPending && update.variables.id === r.id}
              onChange={(enabled) => {
                update.mutate({ id: r.id, enabled })
              }}
            />
            <Button
              size="small"
              variant="ghost"
              aria-label={t.rules.edit(r.value)}
              onClick={() => {
                editor.open(r)
              }}
            >
              {t.common.edit}
            </Button>
            <RemoveButton
              name={r.value}
              pending={remove.isPending && remove.variables === r.id}
              onConfirm={() => {
                remove.mutate(r.id)
              }}
            />
          </RowActions>
        ),
      },
    ]
  }, [t, fmt, isAdmin, groupItems, update, remove, editor])

  return (
    <>
      <p className={styles.muted}>{t.rules.intro}</p>
      {isAdmin ? null : <ReadOnlyNote />}
      {editor.editing ? (
        <RuleEditor
          rule={editor.editing === 'new' ? null : editor.editing}
          groups={groupItems}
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
              {t.rules.add}
            </Button>
          ) : null
        }
        flush
      >
        <ActionError error={update.error ?? remove.error} />
        {rules.data ? (
          <DataTable
            columns={columns}
            rows={rules.data.items}
            getRowId={(r) => r.id}
            caption={t.rules.caption}
            empty={t.rules.empty}
          />
        ) : rules.isError ? (
          <ErrorState error={rules.error} onRetry={() => void rules.refetch()} />
        ) : (
          <Loading />
        )}
      </Card>
    </>
  )
}

function RuleEditor({
  rule,
  groups,
  onDone,
}: {
  rule: DomainRule | null
  groups: readonly Group[]
  onDone: () => void
}) {
  const { t } = useI18n()
  const create = useCreateRule()
  const update = useUpdateRule()
  const mutation = rule ? update : create
  const defaultGroup = groups.find((g) => g.isDefault)?.id
  const [form, setForm] = useState({
    action: rule?.action ?? 'block',
    match: rule?.match ?? 'exact',
    value: rule?.value ?? '',
    comment: rule?.comment ?? '',
    groups: rule?.groups ?? (defaultGroup ? [defaultGroup] : []),
  })
  const [checked, setChecked] = useState(false)
  const value = form.value.trim()
  const local = {
    value:
      form.match === 'regex'
        ? value
          ? undefined
          : t.rules.needPattern
        : DOMAIN.test(value)
          ? undefined
          : t.rules.badDomain,
    groups: form.groups.length ? undefined : t.lists.needGroup,
  }
  const server = fieldErrors(mutation.error)
  const shown = (field: 'value' | 'groups') => (checked ? local[field] : undefined) ?? server[field]

  return (
    <EditPanel
      title={rule ? t.rules.edit(rule.value) : t.rules.add}
      error={mutation.error}
      pending={mutation.isPending}
      submitLabel={rule ? undefined : t.common.add}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (local.value ?? local.groups) return
        const body = {
          action: form.action,
          match: form.match,
          value,
          comment: form.comment.trim(),
          groups: form.groups,
        }
        if (rule) update.mutate({ id: rule.id, ...body }, { onSuccess: onDone })
        else create.mutate(body, { onSuccess: onDone })
      }}
    >
      <FormField label={t.rules.action} error={server.action}>
        {(props) => (
          <select
            {...props}
            className={inputClass}
            value={form.action}
            onChange={(event) => {
              setForm({ ...form, action: event.target.value as RuleAction })
            }}
          >
            <option value="block">{t.rules.actions.block}</option>
            <option value="allow">{t.rules.actions.allow}</option>
          </select>
        )}
      </FormField>
      <FormField label={t.rules.match} error={server.match}>
        {(props) => (
          <select
            {...props}
            className={inputClass}
            value={form.match}
            onChange={(event) => {
              setForm({ ...form, match: event.target.value as RuleMatch })
            }}
          >
            <option value="exact">{t.rules.matches.exact}</option>
            <option value="subtree">{t.rules.matches.subtree}</option>
            <option value="regex">{t.rules.matches.regex}</option>
          </select>
        )}
      </FormField>
      <FormField
        label={form.match === 'regex' ? t.rules.pattern : t.rules.value}
        hint={t.rules.valueHint[form.match]}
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
            maxLength={255}
            value={form.value}
            onChange={(event) => {
              setForm({ ...form, value: event.target.value })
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
      <GroupPicker
        groups={groups}
        value={form.groups}
        error={shown('groups')}
        onChange={(next) => {
          setForm({ ...form, groups: next })
        }}
      />
    </EditPanel>
  )
}
