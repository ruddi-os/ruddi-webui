// SPDX-License-Identifier: AGPL-3.0-or-later
// SSH: off until an admin turns it on with their password. A key opens it, and,
// where an admin allows it, the user name and password of an admin. Adding a key
// asks for the password too, as a key gives full control.
import { useId, useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  sessionQuery,
  sshQuery,
  useAddSshKey,
  useChangeSsh,
  useDeleteSshKey,
} from '../../api/queries.ts'
import type { Ssh, SshKey } from '../../api/types.ts'
import { DataTable, type DataColumn } from '../../components/DataTable.tsx'
import {
  ActionError,
  ConfirmButton,
  EditPanel,
  FormField,
  RemoveButton,
  RowActions,
} from '../../components/forms.tsx'
import formStyles from '../../components/forms.module.css'
import { inputClass } from '../../components/inputClass.ts'
import { Badge, Button, Card, ErrorState, Facts, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { cx } from '../../lib/cx.ts'
import { fieldErrors } from '../../lib/errors.ts'
import { useEditor } from '../../lib/useEditor.ts'
import styles from '../pages.module.css'
import { PasswordField } from './PasswordField.tsx'

export function SshSection({ isAdmin }: { isAdmin: boolean }) {
  const ssh = useQuery(sshQuery)
  const editor = useEditor<true>()
  const s = ssh.data
  if (!s) {
    return ssh.isError ? (
      <Card>
        <ErrorState error={ssh.error} onRetry={() => void ssh.refetch()} />
      </Card>
    ) : (
      <Loading />
    )
  }
  return (
    <>
      <StateCard ssh={s} isAdmin={isAdmin} />
      {editor.editing ? <KeyEditor onDone={editor.close} /> : null}
      <KeysCard
        ssh={s}
        isAdmin={isAdmin}
        adding={editor.editing !== null}
        onAdd={() => {
          editor.open(true)
        }}
      />
    </>
  )
}

function StateCard({ ssh, isAdmin }: { ssh: Ssh; isAdmin: boolean }) {
  const { t } = useI18n()
  const [allowing, setAllowing] = useState(false)
  const session = useQuery(sessionQuery)
  const host = globalThis.location.hostname.replace(/^\[|\]$/g, '')
  const name = ssh.passwordLogin ? session.data?.user.name : 'root'
  const ways = !ssh.passwordLogin
    ? t.system.wayKey
    : ssh.keys.length > 0
      ? t.system.wayBoth
      : t.system.wayPassword

  return (
    <Card title={t.system.sshTitle}>
      <div className={styles.cardStack}>
        <p className={styles.stepsIntro}>{t.system.sshIntro}</p>
        <Facts
          items={[
            [
              t.system.sshState,
              <Badge key="state" tone={ssh.enabled ? 'warning' : 'neutral'}>
                {ssh.enabled ? t.common.on : t.common.off}
              </Badge>,
            ],
            ...(ssh.enabled ? [[t.system.ways, ways] as [string, string]] : []),
            ...(ssh.enabled && isAdmin && name
              ? [
                  [
                    t.system.command,
                    <code key="command" className={styles.mono}>
                      {`ssh ${name}@${host}`}
                    </code>,
                  ] as [string, ReactNode],
                ]
              : []),
          ]}
        />
        {!isAdmin ? null : !ssh.enabled ? (
          <TurnOnForm ssh={ssh} />
        ) : allowing && !ssh.passwordLogin ? (
          <TurnOnForm
            ssh={ssh}
            onDone={() => {
              setAllowing(false)
            }}
          />
        ) : (
          <SshControls
            ssh={ssh}
            onAllow={() => {
              setAllowing(true)
            }}
          />
        )}
        <p className={cx(styles.small, styles.muted)}>{t.system.screenNote}</p>
      </div>
    </Card>
  )
}

function SshControls({ ssh, onAllow }: { ssh: Ssh; onAllow: () => void }) {
  const { t } = useI18n()
  const change = useChangeSsh()
  return (
    <div>
      <div className={styles.buttonRow}>
        <ConfirmButton
          label={t.system.turnOff}
          question={t.system.turnOffQuestion}
          confirmLabel={t.system.turnOffYes}
          variant="ghost"
          pending={change.isPending}
          onConfirm={() => {
            change.mutate({ enabled: false })
          }}
        />
        {!ssh.passwordLogin ? (
          <Button onClick={onAllow}>{t.system.allowPasswords}</Button>
        ) : ssh.keys.length > 0 ? (
          <ConfirmButton
            label={t.system.keysOnly}
            question={t.system.keysOnlyQuestion}
            confirmLabel={t.system.keysOnlyYes}
            variant="ghost"
            pending={change.isPending}
            onConfirm={() => {
              change.mutate({ enabled: true, passwordLogin: false })
            }}
          />
        ) : null}
      </div>
      <ActionError error={change.error} />
    </div>
  )
}

/** Turns SSH on or, with `onDone`, allows passwords while it is on already. */
function TurnOnForm({ ssh, onDone }: { ssh: Ssh; onDone?: () => void }) {
  const { t } = useI18n()
  const change = useChangeSsh()
  const id = useId()
  const hasKey = ssh.keys.length > 0
  // Null: not touched. Without a key the password is the only way in.
  const [choice, setChoice] = useState<boolean | null>(null)
  const passwordLogin = onDone ? true : (choice ?? !hasKey)
  const [password, setPassword] = useState('')
  const [checked, setChecked] = useState(false)
  const noWay = !hasKey && !passwordLogin
  const missing = checked && !password ? t.system.needPassword : undefined
  const wrong = fieldErrors(change.error).password
  // The other refusals (too many tries) are said under the button.
  const other = wrong ? null : change.error
  const title = onDone ? t.system.allowPasswords : t.system.turnOn

  return (
    <form
      className={styles.cardStack}
      aria-label={title}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        setChecked(true)
        if (!password || noWay) return
        change.mutate({ enabled: true, passwordLogin, password }, { onSuccess: onDone })
      }}
    >
      <div>
        {onDone ? null : (
          <label className={formStyles.check}>
            <input
              type="checkbox"
              checked={passwordLogin}
              aria-describedby={id}
              onChange={(event) => {
                setChoice(event.target.checked)
              }}
            />
            {t.system.passwordLogin}
          </label>
        )}
        <p id={id} className={cx(styles.small, styles.muted)}>
          {t.system.passwordLoginHint}
        </p>
        {noWay ? <p className={styles.small}>{t.system.needWay}</p> : null}
      </div>
      <div className={formStyles.panelFields}>
        <PasswordField
          value={password}
          onChange={setPassword}
          error={missing ?? wrong}
          hint={t.system.passwordHint}
        />
      </div>
      <span className={styles.buttonRow}>
        <Button type="submit" variant="primary" disabled={change.isPending || noWay}>
          {title}
        </Button>
        {onDone ? <Button onClick={onDone}>{t.common.cancel}</Button> : null}
      </span>
      <ActionError error={other} />
    </form>
  )
}

function KeysCard({
  ssh,
  isAdmin,
  adding,
  onAdd,
}: {
  ssh: Ssh
  isAdmin: boolean
  adding: boolean
  onAdd: () => void
}) {
  const { t } = useI18n()
  const remove = useDeleteSshKey()
  const columns = useMemo<DataColumn<SshKey>[]>(() => {
    const base: DataColumn<SshKey>[] = [
      {
        id: 'comment',
        header: t.system.keyComment,
        cell: (k) => k.comment || <span className={styles.muted}>{t.common.none}</span>,
      },
      { id: 'type', header: t.system.keyType, cell: (k) => k.type },
      {
        id: 'fingerprint',
        header: t.system.fingerprint,
        priority: 'low',
        cell: (k) => <span className={cx(styles.mono, styles.small)}>{k.fingerprint}</span>,
      },
    ]
    return isAdmin
      ? [
          ...base,
          {
            id: 'actions',
            header: t.common.actions,
            align: 'end',
            cell: (k) => (
              <RowActions>
                <RemoveButton
                  name={k.comment || k.fingerprint}
                  pending={remove.isPending}
                  onConfirm={() => {
                    remove.mutate(k.id)
                  }}
                />
              </RowActions>
            ),
          },
        ]
      : base
  }, [t, isAdmin, remove])

  return (
    <Card
      title={t.system.keysTitle}
      flush
      actions={
        isAdmin ? (
          <Button onClick={onAdd} disabled={adding}>
            {t.system.addKey}
          </Button>
        ) : undefined
      }
    >
      <DataTable
        columns={columns}
        rows={ssh.keys}
        getRowId={(k) => k.id}
        caption={t.system.keysTitle}
        empty={t.system.noKeys}
      />
      {isAdmin && ssh.enabled && !ssh.passwordLogin && ssh.keys.length === 1 ? (
        <p className={cx(styles.small, styles.muted, styles.cardNote)}>{t.system.lastKeyNote}</p>
      ) : null}
      <div className={styles.cardNote}>
        <ActionError error={remove.error} />
      </div>
    </Card>
  )
}

function KeyEditor({ onDone }: { onDone: () => void }) {
  const { t } = useI18n()
  const add = useAddSshKey()
  const [key, setKey] = useState('')
  const [password, setPassword] = useState('')
  const [checked, setChecked] = useState(false)
  const line = key.trim()
  const local = {
    key: line && !line.includes('\n') ? undefined : t.system.needKey,
    password: password ? undefined : t.system.needPassword,
  }
  const sent = fieldErrors(add.error)

  return (
    <EditPanel
      title={t.system.addKey}
      error={add.error}
      pending={add.isPending}
      submitLabel={t.common.add}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (local.key ?? local.password) return
        add.mutate({ key: line, password }, { onSuccess: onDone })
      }}
    >
      <div className={formStyles.wide}>
        <FormField
          label={t.system.key}
          hint={t.system.keyHint}
          error={(checked ? local.key : undefined) ?? sent.key}
        >
          {(props) => (
            <textarea
              {...props}
              className={cx(inputClass, styles.mono)}
              rows={3}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={key}
              onChange={(event) => {
                setKey(event.target.value)
              }}
            />
          )}
        </FormField>
      </div>
      <PasswordField
        value={password}
        onChange={setPassword}
        error={(checked ? local.password : undefined) ?? sent.password}
        hint={t.system.passwordHint}
      />
    </EditPanel>
  )
}
