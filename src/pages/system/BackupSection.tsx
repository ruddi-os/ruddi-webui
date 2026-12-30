// SPDX-License-Identifier: AGPL-3.0-or-later
// Backups: download the settings as a text file, and restore from one. A restore
// first shows what each part would change; the owner picks the parts and gives
// the password again. The network part is left out unless picked, as it can move
// the device to another address.
import { useId, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation } from '@tanstack/react-query'
import { isApiError } from '../../api/client.ts'
import { fetchBackup, useCheckBackup, useRestoreBackup } from '../../api/queries.ts'
import type { BackupCheck, BackupChange, Part } from '../../api/types.ts'
import { ActionError, ConfirmButton, FormField } from '../../components/forms.tsx'
import formStyles from '../../components/forms.module.css'
import { inputClass } from '../../components/inputClass.ts'
import { Button, Card, Facts } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import type { Messages } from '../../i18n/types.ts'
import { cx } from '../../lib/cx.ts'
import { downloadText } from '../../lib/download.ts'
import { fieldErrors } from '../../lib/errors.ts'
import styles from '../pages.module.css'
import { PasswordField } from './PasswordField.tsx'

export function BackupSection() {
  return (
    <>
      <SaveCard />
      <RestoreCard />
    </>
  )
}

function SaveCard() {
  const { t } = useI18n()
  const save = useMutation({
    mutationFn: fetchBackup,
    onSuccess: ({ text, filename }) => {
      downloadText(filename, text)
    },
  })
  return (
    <Card title={t.backup.saveTitle}>
      <div className={styles.cardStack}>
        <p className={styles.stepsIntro}>
          {t.backup.saveIntro} {t.backup.notInIt}
        </p>
        <span>
          <Button
            variant="primary"
            disabled={save.isPending}
            onClick={() => {
              save.mutate()
            }}
          >
            {save.isPending ? t.backup.downloading : t.backup.download}
          </Button>
        </span>
        <p role="status" className={styles.small}>
          {save.data ? t.backup.saved(save.data.filename) : null}
        </p>
        <ActionError error={save.error} />
      </div>
    </Card>
  )
}

/** The problems with a file, as the device lists them. */
function fileProblems(error: unknown, t: Messages): string[] | null {
  if (isApiError(error, 413)) return [t.backup.tooLong]
  if (!isApiError(error, 400)) return null
  const items = (error.problem?.errors ?? [])
    .filter((e) => e.pointer === '/file')
    .map((e) => e.detail)
  return items.length ? items : null
}

// A setting with no value, such as no Wi-Fi name on a wired device, says so.
const shownValue = (value: string | null, t: Messages) =>
  value === null || value === '' ? t.backup.empty : value

const changeText = (c: BackupChange, t: Messages) =>
  c.before === null && c.after === null
    ? t.backup.listChanged(c.setting, c.added, c.removed, c.changed)
    : t.backup.changed(c.setting, shownValue(c.before, t), shownValue(c.after, t))

function RestoreCard() {
  const { t, fmt } = useI18n()
  const id = useId()
  const check = useCheckBackup()
  const restore = useRestoreBackup()
  const [text, setText] = useState<string | null>(null)
  const [picked, setPicked] = useState<Part[]>([])
  const [password, setPassword] = useState('')
  const [wifi, setWifi] = useState('')
  const [checked, setChecked] = useState(false)
  // A new input after each file, so the same file can be picked again.
  const [round, setRound] = useState(0)

  const result: BackupCheck | undefined = check.data
  const problems = fileProblems(check.error, t)
  const needsWifi = Boolean(result?.needsWifiPassphrase && picked.includes('network'))
  const local = {
    parts: picked.length ? undefined : t.backup.needParts,
    password: password ? undefined : t.system.needPassword,
    wifi: needsWifi && !wifi ? t.backup.needWifi : undefined,
  }
  const sent = fieldErrors(restore.error)
  const shown = (field: keyof typeof local, server?: string) =>
    (checked ? local[field] : undefined) ?? server

  const startOver = () => {
    check.reset()
    restore.reset()
    setText(null)
    setPicked([])
    setPassword('')
    setWifi('')
    setChecked(false)
    setRound((r) => r + 1)
  }

  if (restore.data) {
    const r = restore.data
    return (
      <Card title={t.backup.restoreTitle}>
        <div className={styles.cardStack}>
          <div className={styles.cardStack} role="status">
            <p className={styles.stepsIntro}>{t.backup.restored}</p>
            {r.networkPending ? (
              <p className={styles.stepsIntro}>{t.backup.networkPending}</p>
            ) : null}
            {r.dhcpLeftOff ? (
              <p className={styles.stepsIntro}>
                {t.backup.dhcpLeftOff} <Link to="/dhcp">{t.backup.dhcpLink}</Link>
                {t.backup.dhcpAfter}
              </p>
            ) : null}
          </div>
          <span>
            <Button onClick={startOver}>{t.backup.another}</Button>
          </span>
        </div>
      </Card>
    )
  }

  return (
    <Card title={t.backup.restoreTitle}>
      <div className={styles.cardStack}>
        <p className={styles.stepsIntro}>{t.backup.restoreIntro}</p>
        <div className={formStyles.panelFields}>
          <FormField label={t.backup.file}>
            {(props) => (
              <input
                {...props}
                key={round}
                type="file"
                accept=".toml,application/toml,text/plain"
                className={inputClass}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  restore.reset()
                  setChecked(false)
                  void file.text().then((content) => {
                    setText(content)
                    check.mutate(content, {
                      onSuccess: (data) => {
                        // Every part that would change, but the network only when asked.
                        setPicked(
                          data.parts
                            .filter((p) => p.changes.length && p.part !== 'network')
                            .map((p) => p.part),
                        )
                      },
                    })
                  })
                }}
              />
            )}
          </FormField>
        </div>
        {check.isPending ? <p role="status">{t.backup.reading}</p> : null}
        {problems ? (
          <div role="alert" className={styles.warningBox}>
            <p>{t.backup.fileProblems}</p>
            <ul className={styles.steps}>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        ) : (
          <ActionError error={check.error} />
        )}
        {result && text !== null ? (
          <form
            className={styles.cardStack}
            aria-label={t.backup.restoreTitle}
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
            }}
          >
            <Facts
              items={[
                [t.backup.from, result.hostname ?? t.backup.plainFile],
                [
                  t.backup.savedAt,
                  result.savedAt ? fmt.dateTime(result.savedAt) : t.backup.plainFile,
                ],
                [t.backup.version, result.version ?? t.backup.plainFile],
              ]}
            />
            {result.leftOut.length ? (
              <p className={styles.small}>{t.backup.leftOut(result.leftOut.join(', '))}</p>
            ) : null}
            <fieldset
              className={cx(styles.checks)}
              aria-describedby={shown('parts') ? `${id}-parts` : undefined}
            >
              <legend className={formStyles.label}>{t.backup.parts}</legend>
              {result.parts.map((p) => (
                <div key={p.part} className={styles.part}>
                  <label className={formStyles.check}>
                    <input
                      type="checkbox"
                      checked={picked.includes(p.part)}
                      disabled={!p.changes.length}
                      onChange={(event) => {
                        const on = event.target.checked
                        setPicked((all) =>
                          on ? [...all, p.part] : all.filter((x) => x !== p.part),
                        )
                      }}
                    />
                    {t.backup.partNames[p.part]}
                    <span className={styles.muted}>
                      {' '}
                      ({p.changes.length ? t.backup.changes(p.changes.length) : t.backup.noChanges})
                    </span>
                  </label>
                  {p.changes.length ? (
                    <ul className={cx(styles.changeList, styles.small, styles.mono)}>
                      {p.changes.map((c) => (
                        <li key={c.setting}>{changeText(c, t)}</li>
                      ))}
                    </ul>
                  ) : null}
                  {p.part === 'network' && p.changes.length ? (
                    <span className={cx(styles.small, styles.muted)}>{t.backup.networkNote}</span>
                  ) : null}
                </div>
              ))}
              {shown('parts', sent.parts) ? (
                <span id={`${id}-parts`} className={formStyles.fieldError}>
                  {shown('parts', sent.parts)}
                </span>
              ) : null}
            </fieldset>
            <div className={formStyles.panelFields}>
              {needsWifi ? (
                <FormField
                  label={t.backup.wifiPassphrase}
                  hint={t.backup.wifiPassphraseHint}
                  error={shown('wifi', sent.wifiPassphrase)}
                >
                  {(props) => (
                    <input
                      {...props}
                      type="password"
                      className={inputClass}
                      autoComplete="off"
                      value={wifi}
                      onChange={(event) => {
                        setWifi(event.target.value)
                      }}
                    />
                  )}
                </FormField>
              ) : null}
              <PasswordField
                value={password}
                onChange={setPassword}
                error={shown('password', sent.password)}
              />
            </div>
            <div>
              <ConfirmButton
                label={t.backup.restore}
                question={t.backup.restoreQuestion}
                confirmLabel={t.backup.restoreYes}
                confirmVariant="danger"
                pending={restore.isPending}
                onConfirm={() => {
                  setChecked(true)
                  if (local.parts ?? local.password ?? local.wifi) return
                  restore.mutate({
                    file: text,
                    parts: picked,
                    password,
                    ...(needsWifi ? { wifiPassphrase: wifi } : {}),
                  })
                }}
              />
              {(sent.password ?? sent.parts ?? sent.wifiPassphrase) ? null : (
                <ActionError error={restore.error} />
              )}
            </div>
          </form>
        ) : null}
      </div>
    </Card>
  )
}
