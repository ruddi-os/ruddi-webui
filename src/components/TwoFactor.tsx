// SPDX-License-Identifier: AGPL-3.0-or-later
// Two-factor pieces shared by first-boot setup and the account page: adding the
// authenticator app (QR code, typed key, first code) and the recovery code sheet.
import { useState } from 'react'
import { isApiError } from '../api/client.ts'
import { useConfirmTotp } from '../api/queries.ts'
import type { RecoveryCodes, TotpSetup } from '../api/types.ts'
import { useI18n } from '../i18n/context.ts'
import { downloadText } from '../lib/download.ts'
import { formErrorText } from '../lib/errors.ts'
import { CopyButton, FormField } from './forms.tsx'
import { inputClass } from './inputClass.ts'
import { QrCode } from './QrCode.tsx'
import { Button } from './ui.tsx'
import styles from './TwoFactor.module.css'

/** QR code, typed key and the first code from the app, which turns it on. */
export function TotpEnrolment({
  setup,
  onConfirmed,
  onCancel,
  cancelLabel,
}: {
  setup: TotpSetup
  onConfirmed: (codes: RecoveryCodes) => void
  onCancel: () => void
  cancelLabel: string
}) {
  const { t } = useI18n()
  const confirm = useConfirmTotp()
  const [code, setCode] = useState('')
  const wrong = isApiError(confirm.error, 400)

  return (
    <div className={styles.stack}>
      <p className={styles.muted}>{t.setup.scan}</p>
      <div className={styles.enrol}>
        <QrCode value={setup.otpauthUri} label={t.setup.qrLabel} size={176} />
        <div className={styles.manual}>
          <p className={styles.label}>{t.setup.manual}</p>
          <code className={styles.secret}>{setup.secret.replace(/(.{4})(?=.)/g, '$1 ')}</code>
          <div className={styles.actions}>
            <CopyButton text={setup.secret} />
          </div>
          <a className={styles.small} href={setup.otpauthUri}>
            {t.setup.openApp}
          </a>
        </div>
      </div>
      <form
        className={styles.stack}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          confirm.mutate(code, {
            onSuccess: onConfirmed,
            onError: () => {
              setCode('')
            },
          })
        }}
      >
        <FormField label={t.setup.codeLabel} error={wrong ? t.login.wrongCode : undefined}>
          {(props) => (
            <input
              {...props}
              className={inputClass}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, ''))
              }}
            />
          )}
        </FormField>
        {confirm.error && !wrong ? (
          <p className={styles.error} role="alert">
            {formErrorText(confirm.error, t)}
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button type="submit" variant="primary" disabled={confirm.isPending || code.length !== 6}>
            {confirm.isPending ? t.setup.checking : t.setup.turnOn}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            {cancelLabel}
          </Button>
        </div>
      </form>
    </div>
  )
}

/** The recovery codes, with copy and download. They are shown only once. */
export function RecoveryCodeSheet({
  codes,
  hostname,
  username,
}: {
  codes: readonly string[]
  hostname: string
  username: string
}) {
  const { t } = useI18n()
  const text = [t.setup.codesFile(hostname, username), '', ...codes, ''].join('\n')
  return (
    <div className={styles.stack}>
      <p className={styles.muted}>{t.setup.codesIntro}</p>
      <ol className={styles.codes} aria-label={t.setup.codesCaption}>
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ol>
      <div className={styles.actions}>
        <CopyButton text={codes.join('\n')} label={t.setup.copyAll} />
        <Button
          size="small"
          onClick={() => {
            downloadText(`ruddi-recovery-codes-${hostname}-${username}.txt`, text)
          }}
        >
          {t.setup.download}
        </Button>
      </div>
    </div>
  )
}
