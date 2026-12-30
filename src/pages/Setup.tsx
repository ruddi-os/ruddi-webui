// SPDX-License-Identifier: AGPL-3.0-or-later
// First-boot setup: the setup code from the card proves the visitor holds the
// device, then they create the admin account, can turn on two-factor sign-in
// (and save recovery codes), and learn which address to give their router.
import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { isApiError } from '../api/client.ts'
import { setupQuery, systemInfoQuery, useClaimDevice, useStartTotp } from '../api/queries.ts'
import type { RecoveryCodes, TotpSetup } from '../api/types.ts'
import { CopyButton, FormField } from '../components/forms.tsx'
import { inputClass } from '../components/inputClass.ts'
import { Logo } from '../components/Logo.tsx'
import { RecoveryCodeSheet, TotpEnrolment } from '../components/TwoFactor.tsx'
import { Button } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { DEMO_SETUP_CODE } from '../lib/demo.ts'
import { isDemo } from '../lib/env.ts'
import { fieldErrors, formErrorText } from '../lib/errors.ts'
import styles from './Setup.module.css'

const USERNAME = /^[a-z][a-z0-9_-]{0,63}$/
const MIN_PASSWORD = 12
const STEPS = 4

type Step =
  | { name: 'claim' }
  | { name: 'totp'; username: string; password: string }
  | { name: 'codes'; username: string; codes: string[] }
  | { name: 'network' }

const STEP_NUMBER = { claim: 1, totp: 2, codes: 3, network: 4 } as const

// Stable, so React calls it once: focus moves to each step's heading as it
// appears, and screen readers announce the new step.
function focusOnMount(element: HTMLElement | null) {
  element?.focus()
}

export function SetupPage() {
  const { t } = useI18n()
  const { data: setup } = useQuery(setupQuery)
  const hostname = setup?.hostname ?? 'RuDDI OS'
  const [step, setStep] = useState<Step>({ name: 'claim' })

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <Logo height={40} className={styles.logo} />
        <p className={styles.step}>{t.setup.stepOf(STEP_NUMBER[step.name], STEPS)}</p>
        {step.name === 'claim' ? (
          <ClaimStep
            hostname={hostname}
            onClaimed={(username, password) => {
              setStep({ name: 'totp', username, password })
            }}
          />
        ) : null}
        {step.name === 'totp' ? (
          <TotpStep
            password={step.password}
            onSkip={() => {
              setStep({ name: 'network' })
            }}
            onDone={(result) => {
              setStep({ name: 'codes', username: step.username, codes: result.codes })
            }}
          />
        ) : null}
        {step.name === 'codes' ? (
          <CodesStep
            hostname={hostname}
            username={step.username}
            codes={step.codes}
            onNext={() => {
              setStep({ name: 'network' })
            }}
          />
        ) : null}
        {step.name === 'network' ? <NetworkStep /> : null}
        {isDemo && step.name !== 'network' ? (
          <p className={styles.demo}>{t.setup.demoHint(DEMO_SETUP_CODE)}</p>
        ) : null}
      </div>
    </main>
  )
}

function StepTitle({ children }: { children: string }) {
  return (
    <h1 className={styles.title} tabIndex={-1} ref={focusOnMount}>
      {children}
    </h1>
  )
}

function ClaimStep({
  hostname,
  onClaimed,
}: {
  hostname: string
  onClaimed: (username: string, password: string) => void
}) {
  const { t } = useI18n()
  const claim = useClaimDevice()
  const [form, setForm] = useState({ setupCode: '', username: 'admin', password: '', confirm: '' })
  const [checked, setChecked] = useState(false)

  const local = {
    username: USERNAME.test(form.username) ? undefined : t.setup.badUsername,
    password: form.password.length >= MIN_PASSWORD ? undefined : t.setup.shortPassword,
    confirm: form.confirm === form.password ? undefined : t.setup.mismatch,
  }
  const server = fieldErrors(claim.error)
  const errors = {
    setupCode: isApiError(claim.error, 401) ? t.setup.wrongSetupCode : undefined,
    username: checked ? (local.username ?? server.username) : server.username,
    password: checked ? (local.password ?? server.password) : server.password,
    confirm: checked ? local.confirm : undefined,
  }
  const alreadyDone = isApiError(claim.error, 409)
  const formError = isApiError(claim.error, 429)
    ? t.login.tooMany
    : alreadyDone
      ? t.setup.alreadyDone
      : isApiError(claim.error, 401)
        ? null
        : formErrorText(claim.error, t)

  const set = (field: keyof typeof form) => (event: { target: { value: string } }) => {
    setForm({ ...form, [field]: event.target.value })
  }

  return (
    <>
      <StepTitle>{t.setup.claimTitle}</StepTitle>
      <p className={styles.intro}>{t.setup.claimIntro(hostname)}</p>
      <form
        className={styles.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          setChecked(true)
          if (local.username ?? local.password ?? local.confirm) return
          const { username, password } = form
          claim.mutate(
            { setupCode: form.setupCode, username, password },
            {
              onSuccess: () => {
                onClaimed(username, password)
              },
            },
          )
        }}
      >
        <FormField label={t.setup.setupCode} hint={t.setup.setupCodeHint} error={errors.setupCode}>
          {(props) => (
            <input
              {...props}
              className={inputClass}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
              maxLength={32}
              value={form.setupCode}
              onChange={set('setupCode')}
            />
          )}
        </FormField>
        <FormField label={t.setup.username} hint={t.setup.usernameHint} error={errors.username}>
          {(props) => (
            <input
              {...props}
              className={inputClass}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={64}
              value={form.username}
              onChange={set('username')}
            />
          )}
        </FormField>
        <FormField label={t.setup.password} hint={t.setup.passwordHint} error={errors.password}>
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
              onChange={set('password')}
            />
          )}
        </FormField>
        <FormField label={t.setup.confirm} error={errors.confirm}>
          {(props) => (
            <input
              {...props}
              className={inputClass}
              type="password"
              autoComplete="new-password"
              required
              maxLength={256}
              value={form.confirm}
              onChange={set('confirm')}
            />
          )}
        </FormField>
        {formError ? (
          <p className={styles.error} role="alert">
            {formError}
            {alreadyDone ? (
              <>
                {' '}
                <Link to="/login" search={{}}>
                  {t.setup.signIn}
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
        <Button type="submit" variant="primary" disabled={claim.isPending}>
          {claim.isPending ? t.setup.creating : t.setup.create}
        </Button>
      </form>
    </>
  )
}

function TotpStep({
  password,
  onSkip,
  onDone,
}: {
  password: string
  onSkip: () => void
  onDone: (codes: RecoveryCodes) => void
}) {
  const { t } = useI18n()
  const start = useStartTotp()
  const [setup, setSetup] = useState<TotpSetup | null>(null)

  return (
    <>
      <StepTitle>{t.setup.totpTitle}</StepTitle>
      {setup ? (
        <TotpEnrolment
          setup={setup}
          onConfirmed={onDone}
          onCancel={onSkip}
          cancelLabel={t.setup.skip}
        />
      ) : (
        <>
          <p className={styles.intro}>{t.setup.totpIntro}</p>
          {start.error ? (
            <p className={styles.error} role="alert">
              {formErrorText(start.error, t)}
            </p>
          ) : null}
          <div className={styles.actions}>
            <Button
              variant="primary"
              disabled={start.isPending}
              onClick={() => {
                start.mutate({ password }, { onSuccess: setSetup })
              }}
            >
              {start.isPending ? t.setup.totpStarting : t.setup.totpStart}
            </Button>
            <Button variant="ghost" onClick={onSkip}>
              {t.setup.skip}
            </Button>
          </div>
          <p className={styles.note}>{t.setup.skipHint}</p>
        </>
      )}
    </>
  )
}

function CodesStep({
  hostname,
  username,
  codes,
  onNext,
}: {
  hostname: string
  username: string
  codes: readonly string[]
  onNext: () => void
}) {
  const { t } = useI18n()
  const [saved, setSaved] = useState(false)

  return (
    <>
      <StepTitle>{t.setup.codesTitle}</StepTitle>
      <RecoveryCodeSheet codes={codes} hostname={hostname} username={username} />
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={saved}
          onChange={(event) => {
            setSaved(event.target.checked)
          }}
        />
        {t.setup.saved}
      </label>
      <Button variant="primary" disabled={!saved} onClick={onNext}>
        {t.setup.next}
      </Button>
    </>
  )
}

function NetworkStep() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { data: info } = useQuery(systemInfoQuery)
  const ipv4 = info?.addresses.ipv4 ?? []
  const ipv6 = info?.addresses.ipv6 ?? []

  return (
    <>
      <StepTitle>{t.setup.networkTitle}</StepTitle>
      <p className={styles.intro}>{t.setup.networkIntro}</p>
      {info && ipv4.length === 0 ? <p className={styles.note}>{t.setup.noAddress}</p> : null}
      <AddressList addresses={ipv4} />
      <p className={styles.note}>{t.setup.reserveTip}</p>
      {ipv6.length ? (
        <>
          <p className={styles.intro}>{t.setup.ipv6Intro}</p>
          <AddressList addresses={ipv6} />
        </>
      ) : null}
      <p className={styles.note}>{t.setup.tryTip}</p>
      <Button
        variant="primary"
        onClick={() => {
          void navigate({ to: '/', replace: true })
        }}
      >
        {t.setup.finish}
      </Button>
    </>
  )
}

function AddressList({ addresses }: { addresses: readonly string[] }) {
  if (!addresses.length) return null
  return (
    <ul className={styles.addresses}>
      {addresses.map((address) => (
        <li key={address} className={styles.address}>
          <code>{address}</code>
          <CopyButton text={address} />
        </li>
      ))}
    </ul>
  )
}
