// SPDX-License-Identifier: AGPL-3.0-or-later
// How RuDDI answers: what a blocked name gets, protection, the cache, and who may
// ask. Each card opens its own editor in place; the cache parts have a tab of their own.
import { useId, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { dnsSettingsQuery, useChangeDnsSettings, useFlushCache } from '../../api/queries.ts'
import type { DnsSettings, KeepCache, ResponseMode } from '../../api/types.ts'
import { ActionError, ConfirmButton, EditPanel, FormField } from '../../components/forms.tsx'
import formStyles from '../../components/forms.module.css'
import { inputClass } from '../../components/inputClass.ts'
import { Button, Card, ErrorState, Facts, Loading } from '../../components/ui.tsx'
import { useI18n } from '../../i18n/context.ts'
import { cx } from '../../lib/cx.ts'
import { joinList } from '../../lib/dhcp.ts'
import {
  dnsChange,
  dnsForm,
  dnsProblems,
  TIME_UNITS,
  type AnswersPart,
  type DnsForm,
  type Duration,
} from '../../lib/dnsSettings.ts'
import { fieldErrors } from '../../lib/errors.ts'
import { useEditor } from '../../lib/useEditor.ts'
import styles from '../pages.module.css'

const MODES: readonly ResponseMode[] = ['null', 'nxdomain', 'nodata', 'refused', 'ip']
const KEEP: readonly KeepCache[] = ['auto', 'on', 'off']

export function AnswersSection({
  isAdmin,
  parts,
}: {
  isAdmin: boolean
  parts: readonly AnswersPart[]
}) {
  const settings = useQuery(dnsSettingsQuery)
  const editor = useEditor<AnswersPart>()
  const s = settings.data

  if (!s) {
    return settings.isError ? (
      <Card>
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      </Card>
    ) : (
      <Loading />
    )
  }
  return (
    <>
      {parts.map((part) =>
        editor.editing === part ? (
          <AnswersEditor key={part} part={part} settings={s} onDone={editor.close} />
        ) : (
          <PartCard
            key={part}
            part={part}
            settings={s}
            isAdmin={isAdmin}
            // One editor at a time, so that a save never drops another one's typing.
            canChange={editor.editing === null}
            onChange={() => {
              editor.open(part)
            }}
          />
        ),
      )}
    </>
  )
}

function PartCard({
  part,
  settings: s,
  isAdmin,
  canChange,
  onChange,
}: {
  part: AnswersPart
  settings: DnsSettings
  isAdmin: boolean
  canChange: boolean
  onChange: () => void
}) {
  const { t, fmt } = useI18n()
  const onOff = (on: boolean) => (on ? t.common.on : t.common.off)
  const list = (items: readonly string[]) =>
    items.length ? <span className={styles.mono}>{joinList(items)}</span> : t.common.none
  const titles: Record<AnswersPart, string> = {
    blocked: t.dns.blockedTitle,
    protection: t.dns.protectionTitle,
    cache: t.dns.cacheTitle,
    cacheKeep: t.dns.cacheKeepTitle,
    who: t.dns.whoTitle,
  }
  const facts: Record<AnswersPart, (readonly [string, ReactNode])[]> = {
    blocked: [
      [
        t.dns.responseMode,
        s.responseMode === 'ip' ? (
          <span key="mode">
            {t.dns.responseModes.ip}: <span className={styles.mono}>{joinList(s.responseIps)}</span>
          </span>
        ) : (
          t.dns.responseModes[s.responseMode]
        ),
      ],
      [t.dns.blockTtl, t.dns.seconds(fmt.number(s.blockTtlSeconds))],
      [t.dns.cname, onOff(s.cnameInspection)],
    ],
    protection: [
      [t.dns.rebinding, onOff(s.rebindingProtection)],
      ...(s.rebindingProtection ? [[t.dns.rebindingAllow, list(s.rebindingAllow)] as const] : []),
      [
        t.dns.special,
        <span key="special" className={styles.lines}>
          {(['dohCanary', 'privateRelay', 'resolverArpa'] as const).map((k) => (
            <span key={k}>
              {t.dns.specials[k]}: {onOff(s.specialDomains[k])}
            </span>
          ))}
        </span>,
      ],
      [
        t.dns.rateLimit,
        s.rateLimitPerMinute ? t.dns.perMinute(fmt.number(s.rateLimitPerMinute)) : t.dns.noLimit,
      ],
    ],
    cache: [
      [t.dns.cacheEntries, s.cacheEntries ? fmt.number(s.cacheEntries) : t.dns.noCache],
      [t.dns.serveStale, onOff(s.serveStale)],
      ...(s.serveStale ? [[t.dns.serveStaleMax, fmt.span(s.serveStaleMaxSeconds)] as const] : []),
      [t.dns.prefetch, onOff(s.prefetch)],
      [t.dns.keepCache, t.dns.keepCaches[s.keepCache]],
    ],
    cacheKeep: [
      [
        t.dns.cacheMinTtl,
        s.cacheMinTtlSeconds ? fmt.span(s.cacheMinTtlSeconds) : t.dns.asServerSays,
      ],
      [t.dns.cacheMaxTtl, fmt.span(s.cacheMaxTtlSeconds)],
      [
        t.dns.cacheNegativeTtl,
        s.cacheMaxNegativeTtlSeconds ? fmt.span(s.cacheMaxNegativeTtlSeconds) : t.dns.notKept,
      ],
      [t.dns.cacheExclude, list(s.cacheExclude)],
    ],
    who: [
      [
        t.dns.localDomain,
        <span key="domain" className={styles.mono}>
          {s.localDomain}
        </span>,
      ],
      [t.dns.allowClients, list(s.allowClients)],
      [t.dns.ownNetworks, s.allowLocalNetworks ? t.dns.ownNetworksAsk : t.dns.ownNetworksListed],
      [t.dns.trustedRouters, list(s.trustedRouters)],
    ],
  }
  return (
    <Card
      title={titles[part]}
      actions={
        isAdmin ? (
          <Button
            onClick={onChange}
            disabled={!canChange}
            aria-label={`${t.dns.change}: ${titles[part]}`}
          >
            {t.dns.change}
          </Button>
        ) : undefined
      }
    >
      <div className={styles.cardStack}>
        <Facts items={facts[part]} />
        {part === 'cache' && isAdmin ? <FlushCache /> : null}
      </div>
    </Card>
  )
}

function FlushCache() {
  const { t } = useI18n()
  const flush = useFlushCache()
  return (
    <div>
      {flush.isSuccess ? (
        <p role="status">{t.dns.flushed}</p>
      ) : (
        <ConfirmButton
          label={t.dns.flush}
          question={t.dns.flushQuestion}
          confirmLabel={t.dns.flushYes}
          variant="ghost"
          pending={flush.isPending}
          onConfirm={() => {
            flush.mutate()
          }}
        />
      )}
      <ActionError error={flush.error} />
    </div>
  )
}

function AnswersEditor({
  part,
  settings,
  onDone,
}: {
  part: AnswersPart
  settings: DnsSettings
  onDone: () => void
}) {
  const { t } = useI18n()
  const id = useId()
  const change = useChangeDnsSettings()
  const [form, setForm] = useState<DnsForm>(() => dnsForm(settings))
  const [checked, setChecked] = useState(false)
  const set = (patch: Partial<DnsForm>) => {
    setForm((f) => ({ ...f, ...patch }))
  }
  const local = dnsProblems(part, form, t)
  const sent = fieldErrors(change.error)
  const shown = (field: keyof DnsForm) => (checked ? local[field] : undefined) ?? sent[field]
  const titles: Record<AnswersPart, string> = {
    blocked: t.dns.blockedTitle,
    protection: t.dns.protectionTitle,
    cache: t.dns.cacheTitle,
    cacheKeep: t.dns.cacheKeepTitle,
    who: t.dns.whoTitle,
  }

  type TextField = {
    [K in keyof DnsForm]: DnsForm[K] extends string ? K : never
  }[keyof DnsForm]
  const text = (
    field: TextField,
    label: string,
    hint?: string,
    extra: { mono?: boolean; numeric?: boolean; wide?: boolean } = {},
  ) => (
    <div className={extra.wide ? formStyles.wide : undefined}>
      <FormField label={label} hint={hint} error={shown(field)}>
        {(props) => (
          <input
            {...props}
            className={cx(inputClass, extra.mono && styles.mono)}
            inputMode={extra.numeric ? 'numeric' : undefined}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={form[field]}
            onChange={(event) => {
              set({ [field]: event.target.value })
            }}
          />
        )}
      </FormField>
    </div>
  )
  type CheckField = {
    [K in keyof DnsForm]: DnsForm[K] extends boolean ? K : never
  }[keyof DnsForm]
  type TimeField = {
    [K in keyof DnsForm]: DnsForm[K] extends Duration ? K : never
  }[keyof DnsForm]
  const time = (field: TimeField, label: string, hint: string) => (
    <TimeInput
      label={label}
      hint={hint}
      error={shown(field)}
      value={form[field]}
      onChange={(value) => {
        set({ [field]: value })
      }}
    />
  )
  const check = (field: CheckField, label: string, hint?: string) => (
    <>
      <label className={formStyles.check}>
        <input
          type="checkbox"
          checked={form[field]}
          aria-describedby={hint ? `${id}-${field}-hint` : undefined}
          onChange={(event) => {
            set({ [field]: event.target.checked })
          }}
        />
        {label}
      </label>
      {hint ? (
        <span id={`${id}-${field}-hint`} className={formStyles.hint}>
          {hint}
        </span>
      ) : null}
    </>
  )

  return (
    <EditPanel
      title={titles[part]}
      error={change.error}
      pending={change.isPending}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (Object.values(local).some(Boolean)) return
        const body = dnsChange(part, form, settings)
        if (!Object.keys(body).length) {
          onDone()
          return
        }
        change.mutate(body, { onSuccess: onDone })
      }}
    >
      {part === 'blocked' ? (
        <>
          <fieldset className={cx(styles.choices, formStyles.wide)}>
            <legend className={formStyles.label}>{t.dns.responseMode}</legend>
            {MODES.map((m) => (
              <div key={m} className={styles.choice}>
                <input
                  type="radio"
                  id={`${id}-${m}`}
                  name={`${id}-mode`}
                  checked={form.responseMode === m}
                  onChange={() => {
                    set({ responseMode: m })
                  }}
                />
                <label htmlFor={`${id}-${m}`}>{t.dns.responseModes[m]}</label>
              </div>
            ))}
          </fieldset>
          {form.responseMode === 'ip'
            ? text('responseIps', t.dns.responseIps, t.dns.responseIpsHint, { mono: true })
            : null}
          {text('blockTtlSeconds', t.dns.blockTtl, t.dns.blockTtlHint, { numeric: true })}
          <div className={formStyles.wide}>{check('cnameInspection', t.dns.cname)}</div>
        </>
      ) : null}
      {part === 'protection' ? (
        <>
          <div className={cx(styles.checks, formStyles.wide)}>
            {check('rebindingProtection', t.dns.rebinding)}
          </div>
          {form.rebindingProtection
            ? text('rebindingAllow', t.dns.rebindingAllow, t.dns.rebindingAllowHint, {
                mono: true,
                wide: true,
              })
            : null}
          <fieldset className={cx(styles.checks, formStyles.wide)}>
            <legend className={formStyles.label}>{t.dns.special}</legend>
            <span className={cx(styles.small, styles.muted)}>{t.dns.specialHint}</span>
            {check('dohCanary', t.dns.specials.dohCanary)}
            {check('privateRelay', t.dns.specials.privateRelay)}
            {check('resolverArpa', t.dns.specials.resolverArpa)}
          </fieldset>
          {text('rateLimitPerMinute', t.dns.rateLimit, t.dns.rateLimitHint, { numeric: true })}
        </>
      ) : null}
      {part === 'cache' ? (
        <>
          {text('cacheEntries', t.dns.cacheEntries, t.dns.cacheEntriesHint, { numeric: true })}
          <FormField label={t.dns.keepCache} error={sent.keepCache}>
            {(props) => (
              <select
                {...props}
                className={inputClass}
                value={form.keepCache}
                onChange={(event) => {
                  set({ keepCache: KEEP.find((k) => k === event.target.value) ?? 'auto' })
                }}
              >
                {KEEP.map((k) => (
                  <option key={k} value={k}>
                    {t.dns.keepCaches[k]}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <div className={cx(styles.checks, formStyles.wide)}>
            {check('serveStale', t.dns.serveStale)}
          </div>
          {form.serveStale
            ? time('serveStaleMaxSeconds', t.dns.serveStaleMax, t.dns.serveStaleMaxHint)
            : null}
          <div className={cx(styles.checks, formStyles.wide)}>
            {check('prefetch', t.dns.prefetch)}
          </div>
        </>
      ) : null}
      {part === 'cacheKeep' ? (
        <>
          <p className={cx(styles.small, styles.muted, formStyles.wide)}>{t.dns.emptiesCache}</p>
          {time('cacheMinTtlSeconds', t.dns.cacheMinTtl, t.dns.cacheMinTtlHint)}
          {time('cacheMaxTtlSeconds', t.dns.cacheMaxTtl, t.dns.cacheMaxTtlHint)}
          {time('cacheMaxNegativeTtlSeconds', t.dns.cacheNegativeTtl, t.dns.cacheNegativeTtlHint)}
          {text('cacheExclude', t.dns.cacheExclude, t.dns.cacheExcludeHint, {
            mono: true,
            wide: true,
          })}
        </>
      ) : null}
      {part === 'who' ? (
        <>
          {text('localDomain', t.dns.localDomain, t.dns.localDomainHint, { mono: true })}
          {text('allowClients', t.dns.allowClients, t.dns.allowClientsHint, {
            mono: true,
            wide: true,
          })}
          <div className={cx(styles.checks, formStyles.wide)}>
            {check('allowLocalNetworks', t.dns.allowLocalNetworks, t.dns.allowLocalNetworksHint)}
          </div>
          {text('trustedRouters', t.dns.trustedRouters, t.dns.trustedRoutersHint, {
            mono: true,
            wide: true,
          })}
        </>
      ) : null}
    </EditPanel>
  )
}

/** A time as a whole number and a unit, such as 1 hour. */
function TimeInput({
  label,
  hint,
  error,
  value,
  onChange,
}: {
  label: string
  hint: string
  error: string | undefined
  value: Duration
  onChange: (value: Duration) => void
}) {
  const { t } = useI18n()
  return (
    <FormField label={label} hint={hint} error={error}>
      {(props) => (
        <div className={styles.timeInput}>
          <input
            {...props}
            className={inputClass}
            inputMode="numeric"
            autoComplete="off"
            value={value.amount}
            onChange={(event) => {
              onChange({ ...value, amount: event.target.value })
            }}
          />
          <select
            className={inputClass}
            aria-label={t.dns.unitOf(label)}
            value={value.unit}
            onChange={(event) => {
              onChange({
                ...value,
                unit: TIME_UNITS.find((u) => u === event.target.value) ?? 'seconds',
              })
            }}
          >
            {TIME_UNITS.map((u) => (
              <option key={u} value={u}>
                {t.dns.units[u]}
              </option>
            ))}
          </select>
        </div>
      )}
    </FormField>
  )
}
