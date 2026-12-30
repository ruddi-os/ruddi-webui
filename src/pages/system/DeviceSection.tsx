// SPDX-License-Identifier: AGPL-3.0-or-later
// The device: what it is, its own settings, and restart or shut down.
import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  systemInfoQuery,
  systemSettingsQuery,
  useChangeSystemSettings,
  useRestart,
  useShutdown,
} from '../../api/queries.ts'
import type { ProfileSetting, SystemInfo, SystemSettings } from '../../api/types.ts'
import { ActionError, ConfirmButton, EditPanel, FormField } from '../../components/forms.tsx'
import formStyles from '../../components/forms.module.css'
import { inputClass } from '../../components/inputClass.ts'
import { Button, Card, ErrorState, Facts, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { cx } from '../../lib/cx.ts'
import { fieldErrors } from '../../lib/errors.ts'
import { useEditor } from '../../lib/useEditor.ts'
import { DeviceFacts } from '../DeviceFacts.tsx'
import styles from '../pages.module.css'

const PROFILES: readonly ProfileSetting[] = ['auto', 'lite', 'standard']
const PINS = Array.from({ length: 26 }, (_, i) => i + 2)
const HOSTNAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

export function DeviceSection({ isAdmin }: { isAdmin: boolean }) {
  const { t } = useI18n()
  const info = useQuery(systemInfoQuery)
  const settings = useQuery(systemSettingsQuery)
  const editor = useEditor<true>()
  return (
    <>
      <Card title={t.dashboard.thisDevice}>
        {info.data ? (
          <DeviceFacts info={info.data} detailed />
        ) : info.isError ? (
          <ErrorState error={info.error} onRetry={() => void info.refetch()} />
        ) : (
          <Loading />
        )}
      </Card>
      {settings.data ? (
        editor.editing ? (
          <SettingsEditor settings={settings.data} onDone={editor.close} />
        ) : (
          <SettingsCard
            settings={settings.data}
            info={info.data}
            isAdmin={isAdmin}
            onChange={() => {
              editor.open(true)
            }}
          />
        )
      ) : settings.isError ? (
        <Card>
          <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
        </Card>
      ) : (
        <Loading />
      )}
      {isAdmin ? <PowerCard /> : null}
    </>
  )
}

function SettingsCard({
  settings: s,
  info,
  isAdmin,
  onChange,
}: {
  settings: SystemSettings
  info: SystemInfo | undefined
  isAdmin: boolean
  onChange: () => void
}) {
  const { t } = useI18n()
  return (
    <Card
      title={t.system.settingsTitle}
      actions={
        isAdmin ? (
          <Button onClick={onChange} aria-label={t.system.changeSettings}>
            {t.system.change}
          </Button>
        ) : undefined
      }
    >
      <Facts
        items={[
          [
            t.system.hostname,
            <span key="name" className={styles.mono}>
              {s.hostname}
            </span>,
          ],
          [t.system.statusLed, s.statusLed ? t.common.on : t.system.statusLedOff],
          [
            t.system.resetButton,
            s.resetButtonGpio === null ? t.system.noButton : t.system.pin(s.resetButtonGpio),
          ],
          [
            t.system.profile,
            s.profile === 'auto' && info
              ? t.system.profileNow(t.system.profiles[info.profile])
              : t.system.profiles[s.profile],
          ],
        ]}
      />
    </Card>
  )
}

function SettingsEditor({ settings, onDone }: { settings: SystemSettings; onDone: () => void }) {
  const { t } = useI18n()
  const id = useId()
  const change = useChangeSystemSettings()
  const [hostname, setHostname] = useState(settings.hostname)
  const [statusLed, setStatusLed] = useState(settings.statusLed)
  const [hasButton, setHasButton] = useState(settings.resetButtonGpio !== null)
  const [pin, setPin] = useState(settings.resetButtonGpio ?? 17)
  const [profile, setProfile] = useState(settings.profile)
  const [checked, setChecked] = useState(false)
  const name = hostname.trim().toLowerCase()
  const local = HOSTNAME.test(name) ? undefined : t.system.needHostname
  const sent = fieldErrors(change.error)

  return (
    <EditPanel
      title={t.system.changeSettings}
      error={change.error}
      pending={change.isPending}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (local) return
        change.mutate(
          { hostname: name, statusLed, resetButtonGpio: hasButton ? pin : null, profile },
          { onSuccess: onDone },
        )
      }}
    >
      <FormField
        label={t.system.hostname}
        hint={t.system.hostnameHint}
        error={(checked ? local : undefined) ?? sent.hostname}
      >
        {(props) => (
          <input
            {...props}
            className={cx(inputClass, styles.mono)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={63}
            value={hostname}
            onChange={(event) => {
              setHostname(event.target.value)
            }}
          />
        )}
      </FormField>
      <div className={cx(styles.checks, formStyles.wide)}>
        <label className={formStyles.check}>
          <input
            type="checkbox"
            checked={statusLed}
            onChange={(event) => {
              setStatusLed(event.target.checked)
            }}
          />
          {t.system.statusLedCheck}
        </label>
        <label className={formStyles.check}>
          <input
            type="checkbox"
            checked={hasButton}
            onChange={(event) => {
              setHasButton(event.target.checked)
            }}
          />
          {t.system.resetButtonCheck}
        </label>
      </div>
      {hasButton ? (
        <FormField
          label={t.system.resetButtonPin}
          hint={t.system.resetButtonPinHint}
          error={sent.resetButtonGpio}
        >
          {(props) => (
            <select
              {...props}
              className={inputClass}
              value={pin}
              onChange={(event) => {
                setPin(Number(event.target.value))
              }}
            >
              {PINS.map((p) => (
                <option key={p} value={p}>
                  {t.system.pin(p)}
                </option>
              ))}
            </select>
          )}
        </FormField>
      ) : null}
      <fieldset className={cx(styles.choices, formStyles.wide)}>
        <legend className={formStyles.label}>{t.system.profile}</legend>
        {PROFILES.map((p) => (
          <div key={p} className={styles.choice}>
            <input
              type="radio"
              id={`${id}-${p}`}
              name={`${id}-profile`}
              checked={profile === p}
              aria-describedby={`${id}-${p}-hint`}
              onChange={() => {
                setProfile(p)
              }}
            />
            <label htmlFor={`${id}-${p}`} className={styles.choiceName}>
              {t.system.profiles[p]}
            </label>
            <span id={`${id}-${p}-hint`} className={cx(styles.small, styles.muted)}>
              {t.system.profileHints[p]}
            </span>
          </div>
        ))}
      </fieldset>
    </EditPanel>
  )
}

function PowerCard() {
  const { t } = useI18n()
  const restart = useRestart()
  const shutdown = useShutdown()
  const done = restart.isSuccess
    ? t.system.restarting
    : shutdown.isSuccess
      ? t.system.shuttingDown
      : null
  return (
    <Card title={t.system.powerTitle}>
      {done ? (
        <p role="status">{done}</p>
      ) : (
        <div className={styles.cardStack}>
          <div className={styles.lines}>
            <span>
              <ConfirmButton
                label={t.system.restart}
                question={t.system.restartQuestion}
                confirmLabel={t.system.restartYes}
                variant="ghost"
                pending={restart.isPending}
                disabled={shutdown.isPending}
                onConfirm={() => {
                  restart.mutate()
                }}
              />
            </span>
            <span className={cx(styles.small, styles.muted)}>{t.system.restartHint}</span>
          </div>
          <div className={styles.lines}>
            <span>
              <ConfirmButton
                label={t.system.shutdown}
                question={t.system.shutdownQuestion}
                confirmLabel={t.system.shutdownYes}
                variant="ghost"
                confirmVariant="danger"
                pending={shutdown.isPending}
                disabled={restart.isPending}
                onConfirm={() => {
                  shutdown.mutate()
                }}
              />
            </span>
            <span className={cx(styles.small, styles.muted)}>{t.system.shutdownHint}</span>
          </div>
          <ActionError error={restart.error ?? shutdown.error} />
        </div>
      )}
    </Card>
  )
}
