// SPDX-License-Identifier: AGPL-3.0-or-later
// Users (admins only): add people with the admin or read-only role, change a
// role, set a new password, or turn off two-factor sign-in after a lost phone.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  sessionQuery,
  useCreateUser,
  useDeleteUser,
  useUpdateUser,
  usersQuery,
} from '../../api/queries.ts'
import type { Role, UserAccount, UserUpdate } from '../../api/types.ts'
import { DataTable, type DataColumn } from '../../components/DataTable.tsx'
import {
  ActionError,
  EditPanel,
  FormField,
  RemoveButton,
  RowActions,
} from '../../components/forms.tsx'
import { inputClass } from '../../components/inputClass.ts'
import { Badge, Button, Card, ErrorState, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { cx } from '../../lib/cx.ts'
import { fieldErrors } from '../../lib/errors.ts'
import { useEditor } from '../../lib/useEditor.ts'
import formStyles from '../../components/forms.module.css'

const USERNAME = /^[a-z][a-z0-9_-]{0,63}$/
const MIN_PASSWORD = 12

export function UsersSection() {
  const { t, fmt } = useI18n()
  const users = useQuery(usersQuery)
  const { data: session } = useQuery(sessionQuery)
  const remove = useDeleteUser()
  const editor = useEditor<UserAccount>()
  const me = session?.user.name

  const columns = useMemo<DataColumn<UserAccount>[]>(
    () => [
      {
        id: 'name',
        header: t.users.columns.name,
        cell: (u) => (
          <span>
            <strong>{u.name}</strong> {u.name === me ? t.users.you : null}
          </span>
        ),
      },
      {
        id: 'role',
        header: t.users.columns.role,
        cell: (u) => (
          <Badge tone={u.role === 'admin' ? 'patina' : 'neutral'}>{t.account.role[u.role]}</Badge>
        ),
      },
      {
        id: 'totp',
        header: t.users.columns.twoFactor,
        cell: (u) => (u.totpEnabled ? t.common.on : t.common.off),
      },
      {
        id: 'lastSignIn',
        header: t.users.columns.lastSignIn,
        priority: 'low',
        cell: (u) =>
          u.lastSignIn ? (
            <time dateTime={u.lastSignIn} title={fmt.dateTime(u.lastSignIn)}>
              {fmt.relative(u.lastSignIn)}
            </time>
          ) : (
            t.common.never
          ),
      },
      {
        id: 'actions',
        header: t.common.actions,
        align: 'end',
        cell: (u) => (
          <RowActions>
            <Button
              size="small"
              variant="ghost"
              aria-label={t.users.editUser(u.name)}
              onClick={() => {
                editor.open(u)
              }}
            >
              {t.common.edit}
            </Button>
            {u.name === me ? null : (
              <RemoveButton
                name={u.name}
                pending={remove.isPending && remove.variables === u.name}
                onConfirm={() => {
                  remove.mutate(u.name)
                }}
              />
            )}
          </RowActions>
        ),
      },
    ],
    [t, fmt, me, remove, editor],
  )

  return (
    <>
      {editor.editing === 'new' ? <AddUser onDone={editor.close} /> : null}
      {editor.editing && editor.editing !== 'new' ? (
        <EditUser user={editor.editing} onDone={editor.close} />
      ) : null}
      <Card
        actions={
          <Button
            size="small"
            variant="primary"
            onClick={() => {
              editor.open('new')
            }}
          >
            {t.users.addUser}
          </Button>
        }
        flush
      >
        <ActionError error={remove.error} />
        {users.data ? (
          <DataTable
            columns={columns}
            rows={users.data.items}
            getRowId={(u) => u.name}
            caption={t.users.usersCaption}
          />
        ) : users.isError ? (
          <ErrorState error={users.error} onRetry={() => void users.refetch()} />
        ) : (
          <Loading />
        )}
      </Card>
    </>
  )
}

function RoleSelect({
  value,
  onChange,
  error,
}: {
  value: Role
  onChange: (role: Role) => void
  error: string | undefined
}) {
  const { t } = useI18n()
  return (
    <FormField label={t.users.role} hint={t.users.roleHint} error={error}>
      {(props) => (
        <select
          {...props}
          className={inputClass}
          value={value}
          onChange={(event) => {
            onChange(event.target.value as Role)
          }}
        >
          <option value="admin">{t.account.role.admin}</option>
          <option value="read_only">{t.account.role.read_only}</option>
        </select>
      )}
    </FormField>
  )
}

function AddUser({ onDone }: { onDone: () => void }) {
  const { t } = useI18n()
  const create = useCreateUser()
  const [form, setForm] = useState({
    name: '',
    role: 'read_only' as Role,
    password: '',
    confirm: '',
  })
  const [checked, setChecked] = useState(false)
  const local = {
    name: USERNAME.test(form.name) ? undefined : t.users.badUsername,
    password: form.password.length >= MIN_PASSWORD ? undefined : t.setup.shortPassword,
    confirm: form.confirm === form.password ? undefined : t.setup.mismatch,
  }
  const server = fieldErrors(create.error)
  const shown = (field: 'name' | 'password') =>
    (checked ? local[field] : undefined) ?? server[field]

  return (
    <EditPanel
      title={t.users.addUser}
      error={create.error}
      pending={create.isPending}
      submitLabel={t.common.add}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (local.name ?? local.password ?? local.confirm) return
        create.mutate(
          { name: form.name, role: form.role, password: form.password },
          { onSuccess: onDone },
        )
      }}
    >
      <FormField label={t.users.username} hint={t.setup.usernameHint} error={shown('name')}>
        {(props) => (
          <input
            {...props}
            className={inputClass}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={64}
            value={form.name}
            onChange={(event) => {
              setForm({ ...form, name: event.target.value })
            }}
          />
        )}
      </FormField>
      <RoleSelect
        value={form.role}
        error={server.role}
        onChange={(role) => {
          setForm({ ...form, role })
        }}
      />
      <FormField label={t.setup.password} hint={t.setup.passwordHint} error={shown('password')}>
        {(props) => (
          <input
            {...props}
            className={inputClass}
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            maxLength={256}
            value={form.password}
            onChange={(event) => {
              setForm({ ...form, password: event.target.value })
            }}
          />
        )}
      </FormField>
      <FormField label={t.setup.confirm} error={checked ? local.confirm : undefined}>
        {(props) => (
          <input
            {...props}
            className={inputClass}
            type="password"
            autoComplete="new-password"
            required
            maxLength={256}
            value={form.confirm}
            onChange={(event) => {
              setForm({ ...form, confirm: event.target.value })
            }}
          />
        )}
      </FormField>
    </EditPanel>
  )
}

function EditUser({ user, onDone }: { user: UserAccount; onDone: () => void }) {
  const { t } = useI18n()
  const update = useUpdateUser()
  const [form, setForm] = useState({ role: user.role, password: '', resetTotp: false })
  const [checked, setChecked] = useState(false)
  const localPassword =
    form.password === '' || form.password.length >= MIN_PASSWORD ? undefined : t.setup.shortPassword
  const server = fieldErrors(update.error)

  return (
    <EditPanel
      title={t.users.editUser(user.name)}
      error={update.error}
      pending={update.isPending}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (localPassword) return
        const body: UserUpdate & { name: string } = { name: user.name }
        if (form.role !== user.role) body.role = form.role
        if (form.password) body.password = form.password
        if (form.resetTotp) body.resetTotp = true
        update.mutate(body, { onSuccess: onDone })
      }}
    >
      <RoleSelect
        value={form.role}
        error={server.role}
        onChange={(role) => {
          setForm({ ...form, role })
        }}
      />
      <FormField
        label={t.users.setPassword}
        hint={t.users.setPasswordHint}
        optional
        error={(checked ? localPassword : undefined) ?? server.password}
      >
        {(props) => (
          <input
            {...props}
            className={inputClass}
            type="password"
            autoComplete="new-password"
            maxLength={256}
            value={form.password}
            onChange={(event) => {
              setForm({ ...form, password: event.target.value })
            }}
          />
        )}
      </FormField>
      {user.totpEnabled ? (
        <label className={cx(formStyles.check, formStyles.wide)}>
          <input
            type="checkbox"
            checked={form.resetTotp}
            onChange={(event) => {
              setForm({ ...form, resetTotp: event.target.checked })
            }}
          />
          {t.users.resetTotp}
        </label>
      ) : null}
    </EditPanel>
  )
}
