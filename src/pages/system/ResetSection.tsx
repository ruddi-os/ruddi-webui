// SPDX-License-Identifier: AGPL-3.0-or-later
// The factory reset: erases everything and starts the device as new. It asks for
// the password and once more before it acts. Keeping the network settings lets
// the owner find the device at the same address afterwards.
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useFactoryReset } from '../../api/queries.ts'
import { ActionError, ConfirmButton } from '../../components/forms.tsx'
import formStyles from '../../components/forms.module.css'
import { Card } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { cx } from '../../lib/cx.ts'
import { fieldErrors } from '../../lib/errors.ts'
import styles from '../pages.module.css'
import { PasswordField } from './PasswordField.tsx'

export function ResetSection() {
  const { t } = useI18n()
  const reset = useFactoryReset()
  const [keepNetwork, setKeepNetwork] = useState(true)
  const [password, setPassword] = useState('')
  const [checked, setChecked] = useState(false)
  const missing = checked && !password ? t.system.needPassword : undefined
  const wrong = fieldErrors(reset.error).password

  if (reset.isSuccess) {
    return (
      <Card title={t.system.resetTitle}>
        <p role="status">
          {reset.variables.keepNetwork ? t.system.resettingKept : t.system.resettingNew}
        </p>
      </Card>
    )
  }
  return (
    <Card title={t.system.resetTitle}>
      <div className={styles.cardStack}>
        <p className={styles.stepsIntro}>
          {t.system.resetIntro}{' '}
          <Link to="/system" search={{ tab: 'backup' }}>
            {t.system.backupFirst}
          </Link>{' '}
          {t.system.backupFirstNote}
        </p>
        <div className={cx(styles.checks)}>
          <label className={formStyles.check}>
            <input
              type="checkbox"
              checked={keepNetwork}
              onChange={(event) => {
                setKeepNetwork(event.target.checked)
              }}
            />
            {t.system.keepNetwork}
          </label>
          <span className={cx(styles.small, styles.muted)}>{t.system.keepNetworkHint}</span>
        </div>
        <div className={formStyles.panelFields}>
          <PasswordField value={password} onChange={setPassword} error={missing ?? wrong} />
        </div>
        <div>
          <ConfirmButton
            label={t.system.reset}
            question={t.system.resetQuestion}
            confirmLabel={t.system.resetYes}
            variant="ghost"
            confirmVariant="danger"
            pending={reset.isPending}
            onConfirm={() => {
              setChecked(true)
              if (password) reset.mutate({ password, keepNetwork })
            }}
          />
          {wrong ? null : <ActionError error={reset.error} />}
        </div>
      </div>
    </Card>
  )
}
