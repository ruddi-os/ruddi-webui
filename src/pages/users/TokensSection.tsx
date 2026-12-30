// SPDX-License-Identifier: AGPL-3.0-or-later
// API tokens (admins only): for scripts and home automation. A new token's
// secret is shown once; the device keeps only a hash.
import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { tokensQuery, useCreateToken, useDeleteToken } from '../../api/queries.ts'
import type { ApiToken, TokenCreated, TokenScope } from '../../api/types.ts'
import { DataTable, type DataColumn } from '../../components/DataTable.tsx'
import {
  ActionError,
  CopyButton,
  EditPanel,
  FormField,
  RemoveButton,
  RowActions,
} from '../../components/forms.tsx'
import { inputClass } from '../../components/inputClass.ts'
import { Badge, Button, Card, ErrorState, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { fieldErrors } from '../../lib/errors.ts'
import { useEditor } from '../../lib/useEditor.ts'
import formStyles from '../../components/forms.module.css'
import styles from '../pages.module.css'

const SCOPES: readonly TokenScope[] = ['read', 'blocking', 'admin']
const EXPIRY = { d30: 30, d90: 90, d365: 365, never: null } as const
type Expiry = keyof typeof EXPIRY

function focusOnMount(element: HTMLElement | null) {
  element?.focus()
}

export function TokensSection() {
  const { t, fmt } = useI18n()
  const tokens = useQuery(tokensQuery)
  const remove = useDeleteToken()
  const editor = useEditor<never>()
  const [created, setCreated] = useState<TokenCreated | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)

  const columns = useMemo<DataColumn<ApiToken>[]>(() => {
    const when = (iso: string | null, empty: string) =>
      iso ? (
        <time dateTime={iso} title={fmt.dateTime(iso)}>
          {fmt.relative(iso)}
        </time>
      ) : (
        empty
      )
    return [
      { id: 'name', header: t.users.tokenName, cell: (k) => <strong>{k.name}</strong> },
      {
        id: 'scope',
        header: t.users.columns.scope,
        cell: (k) => (
          <Badge tone={k.scope === 'admin' ? 'warning' : 'neutral'}>
            {t.users.scopeShort[k.scope]}
          </Badge>
        ),
      },
      { id: 'owner', header: t.users.columns.owner, priority: 'low', cell: (k) => k.owner },
      {
        id: 'lastUsed',
        header: t.users.columns.lastUsed,
        priority: 'low',
        cell: (k) => when(k.lastUsedAt, t.common.never),
      },
      {
        id: 'expires',
        header: t.users.columns.expires,
        cell: (k) => when(k.expiresAt, t.users.expiry.never),
      },
      {
        id: 'actions',
        header: t.common.actions,
        align: 'end',
        cell: (k) => (
          <RowActions>
            <RemoveButton
              name={k.name}
              pending={remove.isPending && remove.variables === k.id}
              onConfirm={() => {
                remove.mutate(k.id)
              }}
            />
          </RowActions>
        ),
      },
    ]
  }, [t, fmt, remove])

  return (
    <>
      <p className={styles.muted}>{t.users.tokensIntro}</p>
      {editor.editing ? (
        <AddToken
          onCancel={editor.close}
          onCreated={(result) => {
            editor.dismiss()
            setCreated(result)
          }}
        />
      ) : null}
      {created ? (
        <Card>
          <div className={formStyles.panel}>
            <h2 className={formStyles.panelTitle} tabIndex={-1} ref={focusOnMount}>
              {t.users.secretTitle(created.token.name)}
            </h2>
            <p className={styles.muted}>{t.users.secretIntro}</p>
            <code className={styles.secret}>{created.secret}</code>
            <div className={formStyles.panelActions}>
              <CopyButton text={created.secret} />
              <Button
                variant="primary"
                onClick={() => {
                  setCreated(null)
                  addButton.current?.focus()
                }}
              >
                {t.users.done}
              </Button>
            </div>
          </div>
        </Card>
      ) : null}
      <Card
        actions={
          <Button
            ref={addButton}
            size="small"
            variant="primary"
            onClick={() => {
              setCreated(null)
              editor.open('new')
            }}
          >
            {t.users.addToken}
          </Button>
        }
        flush
      >
        <ActionError error={remove.error} />
        {tokens.data ? (
          <DataTable
            columns={columns}
            rows={tokens.data.items}
            getRowId={(k) => k.id}
            caption={t.users.tokensCaption}
            empty={t.users.noTokens}
          />
        ) : tokens.isError ? (
          <ErrorState error={tokens.error} onRetry={() => void tokens.refetch()} />
        ) : (
          <Loading />
        )}
      </Card>
    </>
  )
}

function AddToken({
  onCancel,
  onCreated,
}: {
  onCancel: () => void
  onCreated: (created: TokenCreated) => void
}) {
  const { t } = useI18n()
  const create = useCreateToken()
  const [form, setForm] = useState({
    name: '',
    scope: 'read' as TokenScope,
    expiry: 'd365' as Expiry,
  })
  const [checked, setChecked] = useState(false)
  const localName = form.name.trim() ? undefined : t.users.needName
  const server = fieldErrors(create.error)

  return (
    <EditPanel
      title={t.users.addToken}
      error={create.error}
      pending={create.isPending}
      submitLabel={t.users.addToken}
      onCancel={onCancel}
      onSubmit={() => {
        setChecked(true)
        if (localName) return
        create.mutate(
          { name: form.name.trim(), scope: form.scope, expiresInDays: EXPIRY[form.expiry] },
          { onSuccess: onCreated },
        )
      }}
    >
      <FormField
        label={t.users.tokenName}
        hint={t.users.tokenNameHint}
        error={(checked ? localName : undefined) ?? server.name}
      >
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
      <FormField label={t.users.scope} error={server.scope}>
        {(props) => (
          <select
            {...props}
            className={inputClass}
            value={form.scope}
            onChange={(event) => {
              setForm({ ...form, scope: event.target.value as TokenScope })
            }}
          >
            {SCOPES.map((scope) => (
              <option key={scope} value={scope}>
                {t.users.scopes[scope]}
              </option>
            ))}
          </select>
        )}
      </FormField>
      <FormField label={t.users.expires} error={server.expiresInDays}>
        {(props) => (
          <select
            {...props}
            className={inputClass}
            value={form.expiry}
            onChange={(event) => {
              setForm({ ...form, expiry: event.target.value as Expiry })
            }}
          >
            {(Object.keys(EXPIRY) as Expiry[]).map((key) => (
              <option key={key} value={key}>
                {t.users.expiry[key]}
              </option>
            ))}
          </select>
        )}
      </FormField>
    </EditPanel>
  )
}
