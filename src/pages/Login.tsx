// SPDX-License-Identifier: AGPL-3.0-or-later
// Two-step sign-in: username and password first, then, for accounts with
// two-factor sign-in on, the code from an authenticator app (or a recovery code)
// on its own screen.
import { useId, useState } from 'react'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { isApiError } from '../api/client.ts'
import { CLOCK_UNSYNCED, LOGIN_CHALLENGE_EXPIRED } from '../api/problems.ts'
import { isTotpChallenge, useLogin, useLoginTotp } from '../api/queries.ts'
import type { Messages } from '../i18n/types.ts'
import { Logo } from '../components/Logo.tsx'
import { inputClass } from '../components/inputClass.ts'
import { Button, Field } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { demoResetSetup } from '../lib/demo.ts'
import { isDemo } from '../lib/env.ts'
import styles from './Login.module.css'

const route = getRouteApi('/login')

// Stable, so React calls it once when the code step appears: focus moves to the
// code box for keyboard and screen reader users.
function focusOnMount(input: HTMLInputElement | null) {
  input?.focus()
}

interface CodeStep {
  username: string
  challenge: string
}

function errorText(error: Error | null, t: Messages, wrong: string): string | null {
  if (!error) return null
  if (isApiError(error, 429)) return t.login.tooMany
  if (isApiError(error, 401)) return wrong
  if (isApiError(error, 0)) return t.common.networkError
  return t.common.error
}

export function LoginPage() {
  const { t } = useI18n()
  const { redirect } = route.useSearch()
  const navigate = useNavigate()
  const [codeStep, setCodeStep] = useState<CodeStep | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const done = () => {
    void navigate({ href: redirect ?? '/', replace: true })
  }

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <Logo height={44} className={styles.logo} />
        {codeStep ? (
          <CodeForm
            step={codeStep}
            onSignedIn={done}
            onRestart={(message) => {
              setNotice(message)
              setCodeStep(null)
            }}
          />
        ) : (
          <PasswordForm
            notice={notice}
            onSignedIn={done}
            onChallenge={(step) => {
              setNotice(null)
              setCodeStep(step)
            }}
          />
        )}
        {isDemo ? (
          <div className={styles.demo}>
            <p>{t.login.demoHint}</p>
            <Button
              size="small"
              className={styles.demoButton}
              onClick={() => {
                demoResetSetup()
                void navigate({ to: '/setup' })
              }}
            >
              {t.setup.demoTry}
            </Button>
          </div>
        ) : null}
      </div>
    </main>
  )
}

function PasswordForm({
  notice,
  onSignedIn,
  onChallenge,
}: {
  notice: string | null
  onSignedIn: () => void
  onChallenge: (step: CodeStep) => void
}) {
  const { t } = useI18n()
  const login = useLogin()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const ids = { user: useId(), pass: useId(), error: useId() }
  const message = errorText(login.error, t, t.login.invalid) ?? notice

  return (
    <>
      <h1 className={styles.title}>{t.login.title}</h1>
      <p className={styles.subtitle}>{t.login.subtitle}</p>
      <form
        className={styles.form}
        aria-describedby={message ? ids.error : undefined}
        onSubmit={(event) => {
          event.preventDefault()
          login.mutate(
            { username, password },
            {
              onSuccess: (result) => {
                // The password is not kept once the server has checked it.
                setPassword('')
                if (isTotpChallenge(result)) onChallenge({ username, challenge: result.challenge })
                else onSignedIn()
              },
            },
          )
        }}
      >
        <Field label={t.login.username} htmlFor={ids.user}>
          <input
            id={ids.user}
            className={inputClass}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={64}
            value={username}
            onChange={(event) => {
              setUsername(event.target.value)
            }}
          />
        </Field>
        <Field label={t.login.password} htmlFor={ids.pass}>
          <input
            id={ids.pass}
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
        </Field>
        {message ? (
          <p id={ids.error} className={styles.error} role="alert">
            {message}
          </p>
        ) : null}
        <Button type="submit" variant="primary" disabled={login.isPending}>
          {login.isPending ? t.login.submitting : t.login.submit}
        </Button>
      </form>
    </>
  )
}

function CodeForm({
  step,
  onSignedIn,
  onRestart,
}: {
  step: CodeStep
  onSignedIn: () => void
  onRestart: (notice: string | null) => void
}) {
  const { t } = useI18n()
  const verify = useLoginTotp()
  const [recovery, setRecovery] = useState(false)
  const [code, setCode] = useState('')
  const ids = { code: useId(), error: useId() }
  const clockUnsynced =
    isApiError(verify.error, 401) && verify.error.problem?.type === CLOCK_UNSYNCED
  const message = clockUnsynced
    ? t.login.clockUnsynced
    : errorText(verify.error, t, recovery ? t.login.wrongRecovery : t.login.wrongCode)

  return (
    <>
      <h1 className={styles.title}>{t.login.codeTitle}</h1>
      <p className={styles.subtitle}>
        {recovery ? t.login.recoverySubtitle(step.username) : t.login.codeSubtitle(step.username)}
      </p>
      <form
        className={styles.form}
        aria-describedby={message ? ids.error : undefined}
        onSubmit={(event) => {
          event.preventDefault()
          verify.mutate(
            recovery
              ? { challenge: step.challenge, recoveryCode: code }
              : { challenge: step.challenge, code },
            {
              onSuccess: onSignedIn,
              onError: (error) => {
                setCode('')
                if (isApiError(error, 401) && error.problem?.type === LOGIN_CHALLENGE_EXPIRED) {
                  onRestart(t.login.expired)
                }
              },
            },
          )
        }}
      >
        {recovery ? (
          <Field label={t.login.recoveryCode} htmlFor={ids.code}>
            <input
              key="recovery"
              id={ids.code}
              ref={focusOnMount}
              className={inputClass}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              minLength={8}
              maxLength={32}
              required
              value={code}
              onChange={(event) => {
                setCode(event.target.value)
              }}
            />
          </Field>
        ) : (
          <Field label={t.login.code} htmlFor={ids.code}>
            <input
              key="app"
              id={ids.code}
              ref={focusOnMount}
              className={inputClass}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              minLength={6}
              maxLength={6}
              required
              value={code}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, ''))
              }}
            />
          </Field>
        )}
        {message ? (
          <p id={ids.error} className={styles.error} role="alert">
            {message}
          </p>
        ) : null}
        <Button type="submit" variant="primary" disabled={verify.isPending}>
          {verify.isPending ? t.login.verifying : t.login.verify}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setRecovery(!recovery)
            setCode('')
            verify.reset()
          }}
        >
          {recovery ? t.login.useApp : t.login.useRecovery}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            onRestart(null)
          }}
        >
          {t.login.back}
        </Button>
      </form>
    </>
  )
}
