// SPDX-License-Identifier: AGPL-3.0-or-later
// Privacy: how much of each query RuDDI records, for how long, what it never
// records, and a way to delete what it has. A stricter level only affects new
// queries, so the delete sits next to it.
import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { privacyQuery, useChangePrivacy, useClearQueries } from '../../api/queries.ts'
import type { PrivacyLevel, PrivacySettings } from '../../api/types.ts'
import { ActionError, ConfirmButton, EditPanel, FormField } from '../../components/forms.tsx'
import formStyles from '../../components/forms.module.css'
import { inputClass } from '../../components/inputClass.ts'
import { Button, Card, ErrorState, Facts, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { cx } from '../../lib/cx.ts'
import { joinList } from '../../lib/dhcp.ts'
import { fieldErrors } from '../../lib/errors.ts'
import { privacyChange, privacyForm, privacyProblems, type PrivacyForm } from '../../lib/privacy.ts'
import { useEditor } from '../../lib/useEditor.ts'
import styles from '../pages.module.css'

const LEVELS: readonly PrivacyLevel[] = ['full', 'hide_clients', 'hide_domains', 'totals', 'off']

export function PrivacySection({ isAdmin }: { isAdmin: boolean }) {
  const privacy = useQuery(privacyQuery)
  const editor = useEditor<true>()
  const p = privacy.data

  if (!p) {
    return privacy.isError ? (
      <Card>
        <ErrorState error={privacy.error} onRetry={() => void privacy.refetch()} />
      </Card>
    ) : (
      <Loading />
    )
  }
  return (
    <>
      <LevelCard privacy={p} isAdmin={isAdmin} />
      {editor.editing ? (
        <KeepEditor privacy={p} onDone={editor.close} />
      ) : (
        <KeepCard
          privacy={p}
          isAdmin={isAdmin}
          onChange={() => {
            editor.open(true)
          }}
        />
      )}
      {isAdmin ? <ClearCard /> : null}
    </>
  )
}

/** The level is saved as soon as it is picked. */
function LevelCard({ privacy, isAdmin }: { privacy: PrivacySettings; isAdmin: boolean }) {
  const { t } = useI18n()
  const change = useChangePrivacy()
  const id = useId()
  const shown = change.isPending ? (change.variables.level ?? privacy.level) : privacy.level
  return (
    <Card title={t.dns.privacyTitle}>
      <fieldset className={styles.choices} disabled={!isAdmin || change.isPending}>
        <legend className="sr-only">{t.dns.privacyTitle}</legend>
        {LEVELS.map((level) => (
          <div key={level} className={styles.choice}>
            <input
              type="radio"
              id={`${id}-${level}`}
              name={id}
              value={level}
              checked={shown === level}
              aria-describedby={`${id}-${level}-hint`}
              onChange={() => {
                change.mutate({ level })
              }}
            />
            <label htmlFor={`${id}-${level}`} className={styles.choiceName}>
              {t.dns.levels[level]}
            </label>
            <span id={`${id}-${level}-hint`} className={cx(styles.small, styles.muted)}>
              {t.dns.levelHints[level]}
            </span>
          </div>
        ))}
      </fieldset>
      <p className={styles.choiceNote}>{t.dns.stricterNote}</p>
      <ActionError error={change.error} />
    </Card>
  )
}

function KeepCard({
  privacy: p,
  isAdmin,
  onChange,
}: {
  privacy: PrivacySettings
  isAdmin: boolean
  onChange: () => void
}) {
  const { t, fmt } = useI18n()
  const list = (items: readonly string[]) =>
    items.length ? <span className={styles.mono}>{joinList(items)}</span> : t.common.none
  const days = (value: number, inUse: number) =>
    value ? t.dns.days(value) : t.dns.automatic(t.dns.days(inUse))
  return (
    <Card
      title={t.dns.keepTitle}
      actions={isAdmin ? <Button onClick={onChange}>{t.dns.change}</Button> : undefined}
    >
      <Facts
        items={[
          [t.dns.queryDays, days(p.queryDays, p.inUse.queryDays)],
          [t.dns.statsDays, t.dns.days(p.statsDays)],
          [
            t.dns.maxMib,
            p.maxMib
              ? t.dns.mib(fmt.number(p.maxMib))
              : t.dns.automatic(t.dns.mib(fmt.number(p.inUse.maxMib))),
          ],
          [t.dns.excludeClients, list(p.excludeClients)],
          [t.dns.excludeDomains, list(p.excludeDomains)],
        ]}
      />
    </Card>
  )
}

function KeepEditor({ privacy, onDone }: { privacy: PrivacySettings; onDone: () => void }) {
  const { t } = useI18n()
  const change = useChangePrivacy()
  const [form, setForm] = useState<PrivacyForm>(() => privacyForm(privacy))
  const [checked, setChecked] = useState(false)
  const local = privacyProblems(form, t)
  const sent = fieldErrors(change.error)
  const shown = (field: keyof PrivacyForm) => (checked ? local[field] : undefined) ?? sent[field]

  const text = (
    field: keyof PrivacyForm,
    label: string,
    hint: string,
    extra: { numeric?: boolean; wide?: boolean } = {},
  ) => (
    <div className={extra.wide ? formStyles.wide : undefined}>
      <FormField label={label} hint={hint} error={shown(field)}>
        {(props) => (
          <input
            {...props}
            className={cx(inputClass, !extra.numeric && styles.mono)}
            inputMode={extra.numeric ? 'numeric' : undefined}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={form[field]}
            onChange={(event) => {
              setForm((f) => ({ ...f, [field]: event.target.value }))
            }}
          />
        )}
      </FormField>
    </div>
  )

  return (
    <EditPanel
      title={t.dns.keepTitle}
      error={change.error}
      pending={change.isPending}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (Object.values(local).some(Boolean)) return
        change.mutate(privacyChange(form), { onSuccess: onDone })
      }}
    >
      {text('queryDays', t.dns.queryDays, t.dns.queryDaysHint, { numeric: true })}
      {text('statsDays', t.dns.statsDays, t.dns.statsDaysHint, { numeric: true })}
      {text('maxMib', t.dns.maxMib, t.dns.maxMibHint, { numeric: true })}
      {text('excludeClients', t.dns.excludeClients, t.dns.excludeClientsHint, { wide: true })}
      {text('excludeDomains', t.dns.excludeDomains, t.dns.excludeDomainsHint, { wide: true })}
    </EditPanel>
  )
}

function ClearCard() {
  const { t } = useI18n()
  const clear = useClearQueries()
  return (
    <Card title={t.dns.clearTitle}>
      <div className={styles.cardStack}>
        <p className={styles.stepsIntro}>{t.dns.clearHint}</p>
        {clear.isSuccess ? (
          <p role="status">{t.dns.cleared}</p>
        ) : (
          <div>
            <ConfirmButton
              label={t.dns.clear}
              question={t.dns.clearQuestion}
              confirmLabel={t.dns.clearYes}
              confirmVariant="danger"
              variant="ghost"
              pending={clear.isPending}
              onConfirm={() => {
                clear.mutate()
              }}
            />
          </div>
        )}
        <ActionError error={clear.error} />
      </div>
    </Card>
  )
}
