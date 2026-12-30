// SPDX-License-Identifier: AGPL-3.0-or-later
// Your account: who you are, a new password, and two-factor sign-in (turn on with
// the app, make new recovery codes, turn off). Changes to how you sign in ask for
// your password again.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  accountQuery,
  systemInfoQuery,
  useChangePassword,
  useDisableTotp,
  useNewRecoveryCodes,
  useStartTotp,
} from '../../api/queries.ts'
import type { Account, RecoveryCodes, TotpSetup } from '../../api/types.ts'
import { FormField } from '../../components/forms.tsx'
import { inputClass } from '../../components/inputClass.ts'
import { RecoveryCodeSheet, TotpEnrolment } from '../../components/TwoFactor.tsx'
import { Badge, Button, Card, ErrorState, Facts, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { fieldErrors, formErrorText } from '../../lib/errors.ts'
import styles from '../pages.module.css'
import formStyles from '../../components/forms.module.css'

const MIN_PASSWORD = 12

export function AccountSection() {
  const { t, fmt } = useI18n()
  const account = useQuery(accountQuery)

  if (account.isError)
    return <ErrorState error={account.error} onRetry={() => void account.refetch()} />
  if (!account.data) return <Loading />
  const a = account.data

  return (
    <>
      <Card title={t.users.tabs.account}>
        <Facts
          items={[
            [t.users.username, a.user.name],
            [t.users.role, t.account.role[a.user.role]],
            [
              t.users.passwordChanged,
              a.passwordChangedAt ? (
                <time dateTime={a.passwordChangedAt} title={fmt.dateTime(a.passwordChangedAt)}>
                  {fmt.relative(a.passwordChangedAt)}
                </time>
              ) : (
                t.common.never
              ),
            ],
            [
              t.users.twoFactor,
              a.totpEnabled ? (
                <Badge tone="good">{t.users.twoFactorOn(a.recoveryCodesLeft)}</Badge>
              ) : (
                <Badge tone="warning">{t.common.off}</Badge>
              ),
            ],
          ]}
        />
      </Card>
      <TwoFactorCard account={a} />
      <PasswordCard />
    </>
  )
}

type TotpMode =
  | { name: 'idle' }
  | { name: 'password'; action: 'on' | 'off' | 'codes' }
  | { name: 'enrol'; setup: TotpSetup }
  | { name: 'codes'; codes: string[] }

function TwoFactorCard({ account }: { account: Account }) {
  const { t } = useI18n()
  const { data: info } = useQuery(systemInfoQuery)
  const [mode, setModeState] = useState<TotpMode>({ name: 'idle' })
  const [status, setStatus] = useState('')
  // After the first change, each step takes focus as it appears, so keyboard and
  // screen reader users aren't left on a button that has gone.
  const [moved, setMoved] = useState(false)
  const setMode = (next: TotpMode) => {
    setMoved(true)
    setModeState(next)
  }
  const focusFirst = moved ? focusOnMount : undefined
  const start = useStartTotp()
  const disable = useDisableTotp()
  const renew = useNewRecoveryCodes()

  const showCodes = (result: RecoveryCodes) => {
    setStatus('')
    setMode({ name: 'codes', codes: result.codes })
  }

  return (
    <Card title={t.users.twoFactor}>
      <div className={formStyles.panel}>
        {mode.name === 'idle' ? (
          <>
            <p className={styles.muted}>{t.setup.totpIntro}</p>
            {account.totpEnabled && account.recoveryCodesLeft <= 3 ? (
              <p className={formStyles.formError}>{t.users.lowCodes}</p>
            ) : null}
            <div className={formStyles.panelActions}>
              {account.totpEnabled ? (
                <>
                  <Button
                    ref={focusFirst}
                    onClick={() => {
                      setMode({ name: 'password', action: 'codes' })
                    }}
                  >
                    {t.users.newCodes}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setMode({ name: 'password', action: 'off' })
                    }}
                  >
                    {t.users.turnOff}
                  </Button>
                </>
              ) : (
                <Button
                  ref={focusFirst}
                  variant="primary"
                  onClick={() => {
                    setMode({ name: 'password', action: 'on' })
                  }}
                >
                  {t.users.turnOn}
                </Button>
              )}
            </div>
          </>
        ) : null}
        {mode.name === 'password' ? (
          <PasswordPrompt
            hint={mode.action === 'codes' ? t.users.newCodesHint : t.users.confirmHint}
            mutation={mode.action === 'on' ? start : mode.action === 'off' ? disable : renew}
            onCancel={() => {
              setMode({ name: 'idle' })
            }}
            onSubmit={(password) => {
              if (mode.action === 'on') {
                start.mutate(
                  { password },
                  {
                    onSuccess: (setup) => {
                      setMode({ name: 'enrol', setup })
                    },
                  },
                )
              } else if (mode.action === 'off') {
                disable.mutate(
                  { password },
                  {
                    onSuccess: () => {
                      setStatus(t.users.turnedOff)
                      setMode({ name: 'idle' })
                    },
                  },
                )
              } else {
                renew.mutate({ password }, { onSuccess: showCodes })
              }
            }}
          />
        ) : null}
        {mode.name === 'enrol' ? (
          <>
            <h3 className={formStyles.panelTitle} tabIndex={-1} ref={focusOnMount}>
              {t.users.turnOn}
            </h3>
            <TotpEnrolment
              setup={mode.setup}
              onConfirmed={showCodes}
              onCancel={() => {
                setMode({ name: 'idle' })
              }}
              cancelLabel={t.common.cancel}
            />
          </>
        ) : null}
        {mode.name === 'codes' ? (
          <>
            <h3 className={formStyles.panelTitle} tabIndex={-1} ref={focusOnMount}>
              {t.setup.codesTitle}
            </h3>
            <RecoveryCodeSheet
              codes={mode.codes}
              hostname={info?.hostname ?? 'ruddi'}
              username={account.user.name}
            />
            <div className={formStyles.panelActions}>
              <Button
                variant="primary"
                onClick={() => {
                  setStatus(t.users.turnedOn)
                  setMode({ name: 'idle' })
                }}
              >
                {t.users.done}
              </Button>
            </div>
          </>
        ) : null}
        <p className="sr-only" role="status">
          {status}
        </p>
      </div>
    </Card>
  )
}

/** Asks for your password again before a change to how you sign in. */
function PasswordPrompt({
  hint,
  mutation,
  onSubmit,
  onCancel,
}: {
  hint: string
  mutation: { error: unknown; isPending: boolean }
  onSubmit: (password: string) => void
  onCancel: () => void
}) {
  const { t } = useI18n()
  const [password, setPassword] = useState('')
  const wrong = fieldErrors(mutation.error).password
  const other = wrong ? null : formErrorText(mutation.error, t)
  return (
    <form
      className={formStyles.panel}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (password) onSubmit(password)
      }}
    >
      <FormField label={t.users.confirmPassword2} hint={hint} error={wrong}>
        {(props) => (
          <input
            {...props}
            ref={focusOnMount}
            className={inputClass}
            type="password"
            autoComplete="current-password"
            required
            maxLength={256}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
            }}
          />
        )}
      </FormField>
      {other ? (
        <p className={formStyles.formError} role="alert">
          {other}
        </p>
      ) : null}
      <div className={formStyles.panelActions}>
        <Button type="submit" variant="primary" disabled={mutation.isPending || !password}>
          {t.users.continue}
        </Button>
        <Button onClick={onCancel}>{t.common.cancel}</Button>
      </div>
    </form>
  )
}

function focusOnMount(element: HTMLElement | null) {
  element?.focus()
}

function PasswordCard() {
  const { t } = useI18n()
  const change = useChangePassword()
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' })
  const [checked, setChecked] = useState(false)
  const local = {
    newPassword: form.newPassword.length >= MIN_PASSWORD ? undefined : t.setup.shortPassword,
    confirm: form.confirm === form.newPassword ? undefined : t.setup.mismatch,
  }
  const server = fieldErrors(change.error)
  const formError = isFieldError(change.error) ? null : formErrorText(change.error, t)

  return (
    <Card title={t.users.changePassword}>
      <form
        className={formStyles.panel}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          setChecked(true)
          if (local.newPassword ?? local.confirm) return
          change.mutate(
            { currentPassword: form.currentPassword, newPassword: form.newPassword },
            {
              onSuccess: () => {
                setChecked(false)
                setForm({ currentPassword: '', newPassword: '', confirm: '' })
              },
            },
          )
        }}
      >
        <div className={formStyles.panelFields}>
          <FormField label={t.users.currentPassword} error={server.currentPassword}>
            {(props) => (
              <input
                {...props}
                className={inputClass}
                type="password"
                autoComplete="current-password"
                required
                maxLength={256}
                value={form.currentPassword}
                onChange={(event) => {
                  setForm({ ...form, currentPassword: event.target.value })
                }}
              />
            )}
          </FormField>
          <FormField
            label={t.users.newPassword}
            hint={t.setup.passwordHint}
            error={(checked ? local.newPassword : undefined) ?? server.newPassword}
          >
            {(props) => (
              <input
                {...props}
                className={inputClass}
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_PASSWORD}
                maxLength={256}
                value={form.newPassword}
                onChange={(event) => {
                  setForm({ ...form, newPassword: event.target.value })
                }}
              />
            )}
          </FormField>
          <FormField label={t.users.confirmPassword} error={checked ? local.confirm : undefined}>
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
        </div>
        {formError ? (
          <p className={formStyles.formError} role="alert">
            {formError}
          </p>
        ) : null}
        <p className="sr-only" role="status">
          {change.isSuccess ? t.users.passwordDone : ''}
        </p>
        <div className={formStyles.panelActions}>
          <Button type="submit" variant="primary" disabled={change.isPending}>
            {change.isPending ? t.common.saving : t.users.changePassword}
          </Button>
          {change.isSuccess ? (
            <span className={styles.muted} aria-hidden="true">
              {t.users.passwordDone}
            </span>
          ) : null}
        </div>
      </form>
    </Card>
  )
}

function isFieldError(error: unknown): boolean {
  return Object.keys(fieldErrors(error)).length > 0
}
