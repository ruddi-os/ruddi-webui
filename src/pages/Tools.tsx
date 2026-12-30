// SPDX-License-Identifier: AGPL-3.0-or-later
// Tools: a DNS lookup through RuDDI or straight to the upstreams, and "why is
// this blocked?", which lists every list and rule that matches a domain for a
// group, with a one-click allow rule.
import { useState } from 'react'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  explainQuery,
  groupsQuery,
  upstreamsQuery,
  useCreateRule,
  useIsAdmin,
  useLookup,
} from '../api/queries.ts'
import type { Explanation, LookupRequest, LookupResult } from '../api/types.ts'
import { DataTable, type DataColumn } from '../components/DataTable.tsx'
import { ActionError, FormField } from '../components/forms.tsx'
import { inputClass } from '../components/inputClass.ts'
import { Badge, Button, Card, ErrorState, Facts, Loading, PageHeader } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import { cx } from '../lib/cx.ts'
import { fieldErrors, formErrorText } from '../lib/errors.ts'
import { blockReasonText } from '../lib/reasons.ts'
import { QTYPES } from '../lib/search.ts'
import { isServerProblem, parseServer } from '../lib/upstream.ts'
import formStyles from '../components/forms.module.css'
import styles from './pages.module.css'

const route = getRouteApi('/_app/tools')
const DOMAIN =
  /^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)*[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.?$/i
const LOOKUP_TYPES = [...QTYPES, 'NS', 'SOA'] as const

export function ToolsPage() {
  const { t } = useI18n()
  return (
    <div className={styles.stack}>
      <PageHeader title={t.tools.title} subtitle={t.tools.subtitle} />
      <ExplainCard />
      <LookupCard />
    </div>
  )
}

function ExplainCard() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const search = route.useSearch()
  const groups = useQuery(groupsQuery)
  const groupItems = groups.data?.items ?? []
  const defaultGroup = groupItems.find((g) => g.isDefault)?.id ?? 'default'
  const asked = { domain: search.explain ?? '', group: search.group ?? defaultGroup }
  const explanation = useQuery(explainQuery(asked.domain, asked.group))
  const [domain, setDomain] = useState(asked.domain)
  const [group, setGroup] = useState(search.group ?? '')
  const [checked, setChecked] = useState(false)
  // Follow the address when it changes from outside, such as a link from the query log.
  const [seen, setSeen] = useState(search)
  if (seen.explain !== search.explain || seen.group !== search.group) {
    setSeen(search)
    setDomain(search.explain ?? '')
    setGroup(search.group ?? '')
  }
  const groupName = (id: string) => groupItems.find((g) => g.id === id)?.name ?? id
  const verdict = explanation.data
    ? explanation.data.verdict === 'blocked'
      ? t.tools.verdictBlocked(explanation.data.domain, groupName(asked.group))
      : t.tools.verdictAllowed(explanation.data.domain, groupName(asked.group))
    : ''
  const localError = DOMAIN.test(domain.trim()) ? undefined : t.tools.badDomain

  return (
    <Card title={t.tools.explain}>
      <form
        className={formStyles.panel}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          setChecked(true)
          if (localError) return
          void navigate({
            to: '/tools',
            search: {
              explain: domain.trim().toLowerCase().replace(/\.$/, ''),
              group: group || undefined,
            },
            replace: true,
          })
        }}
      >
        <div className={formStyles.panelFields}>
          <FormField
            label={t.tools.domain}
            error={(checked ? localError : undefined) ?? fieldErrors(explanation.error).domain}
          >
            {(props) => (
              <input
                {...props}
                className={cx(inputClass, styles.mono)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={253}
                value={domain}
                onChange={(event) => {
                  setDomain(event.target.value)
                }}
              />
            )}
          </FormField>
          <FormField label={t.tools.group}>
            {(props) => (
              <select
                {...props}
                className={inputClass}
                value={group || defaultGroup}
                onChange={(event) => {
                  setGroup(event.target.value)
                }}
              >
                {groupItems.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
          </FormField>
        </div>
        <div className={formStyles.panelActions}>
          <Button type="submit" variant="primary">
            {t.tools.check}
          </Button>
        </div>
      </form>
      <p className="sr-only" aria-live="polite">
        {verdict}
      </p>
      {asked.domain ? (
        <div className={styles.toolResult}>
          {explanation.data ? (
            <ExplanationView
              explanation={explanation.data}
              verdict={verdict}
              groupId={asked.group}
              onChanged={() => void explanation.refetch()}
            />
          ) : explanation.isError ? (
            fieldErrors(explanation.error).domain ? null : (
              <ErrorState error={explanation.error} onRetry={() => void explanation.refetch()} />
            )
          ) : (
            <Loading />
          )}
        </div>
      ) : null}
    </Card>
  )
}

function ExplanationView({
  explanation,
  verdict,
  groupId,
  onChanged,
}: {
  explanation: Explanation
  verdict: string
  groupId: string
  onChanged: () => void
}) {
  const { t } = useI18n()
  const isAdmin = useIsAdmin()
  const allow = useCreateRule()
  const blocked = explanation.verdict === 'blocked'

  return (
    <div className={formStyles.panel}>
      <p className={styles.verdict}>
        <Badge tone={blocked ? 'blocked' : 'good'}>
          {blocked ? t.queries.statuses.blocked : t.dashboard.allowed}
        </Badge>{' '}
        {verdict}
      </p>
      {explanation.matches.length ? (
        <>
          <h3 className={formStyles.label}>{t.tools.matches}</h3>
          <ul className={styles.matchList}>
            {explanation.matches.map((m) => (
              <li key={`${m.source}-${m.id}-${m.entry}`} className={styles.match}>
                <Badge tone={m.action === 'block' ? 'blocked' : 'patina'}>
                  {t.rules.actions[m.action]}
                </Badge>
                <span>
                  {m.source === 'list' ? t.tools.sources.list(m.name) : t.tools.sources.rule}
                </span>
                <code className={styles.mono}>{m.entry}</code>
              </li>
            ))}
          </ul>
          {explanation.matches.some((m) => m.action === 'allow') ? (
            <p className={cx(styles.small, styles.muted)}>{t.tools.allowWins}</p>
          ) : null}
        </>
      ) : (
        <p className={styles.muted}>{t.tools.noMatches}</p>
      )}
      {blocked && isAdmin ? (
        <div className={formStyles.panelActions}>
          <Button
            disabled={allow.isPending}
            onClick={() => {
              allow.mutate(
                {
                  action: 'allow',
                  match: 'exact',
                  value: explanation.domain,
                  groups: [groupId],
                  comment: t.tools.allowComment,
                },
                { onSuccess: onChanged },
              )
            }}
          >
            {t.tools.allowIt}
          </Button>
        </div>
      ) : null}
      {allow.isSuccess ? (
        <p className={cx(styles.small, styles.muted)} role="status">
          {t.tools.allowed}
        </p>
      ) : null}
      <ActionError error={allow.error} />
    </div>
  )
}

/** The choice that shows a text field for a server that is not in the settings. */
const OTHER = 'other'

function LookupCard() {
  const { t } = useI18n()
  const isAdmin = useIsAdmin()
  const lookup = useLookup()
  const upstreams = useQuery(upstreamsQuery)
  const [form, setForm] = useState<LookupRequest>({ name: '', type: 'A', via: 'ruddi' })
  const [serverChoice, setServerChoice] = useState('')
  const [otherServer, setOtherServer] = useState('')
  const [checked, setChecked] = useState(false)
  const configured = upstreams.data?.servers.map((s) => s.server) ?? []
  // Until the person picks one, the first server in the settings.
  const picked = serverChoice !== '' ? serverChoice : (configured[0] ?? '')
  const server = picked === OTHER ? otherServer.trim() : picked
  const parsed = picked === OTHER ? parseServer(server) : null
  const localError = DOMAIN.test(form.name.trim()) ? undefined : t.tools.badDomain
  const localServerError =
    form.via !== 'server'
      ? undefined
      : !server
        ? t.tools.needServer
        : parsed && isServerProblem(parsed)
          ? t.dns.problems[parsed]
          : undefined
  const errors = fieldErrors(lookup.error)
  const fieldError = errors.name
  const serverError = (checked ? localServerError : undefined) ?? errors.server

  return (
    <Card title={t.tools.lookup}>
      <form
        className={formStyles.panel}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          setChecked(true)
          if (localError ?? localServerError) return
          lookup.mutate({
            name: form.name.trim(),
            type: form.type,
            via: form.via,
            ...(form.via === 'server' ? { server } : {}),
          })
        }}
      >
        <div className={formStyles.panelFields}>
          <FormField label={t.tools.name} error={(checked ? localError : undefined) ?? fieldError}>
            {(props) => (
              <input
                {...props}
                className={cx(inputClass, styles.mono)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={253}
                value={form.name}
                onChange={(event) => {
                  setForm({ ...form, name: event.target.value })
                }}
              />
            )}
          </FormField>
          <FormField label={t.tools.type}>
            {(props) => (
              <select
                {...props}
                className={inputClass}
                value={form.type}
                onChange={(event) => {
                  setForm({ ...form, type: event.target.value })
                }}
              >
                {LOOKUP_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            )}
          </FormField>
        </div>
        <fieldset className={formStyles.groups}>
          <legend className={formStyles.label}>{t.tools.via}</legend>
          {(['ruddi', 'upstreams', 'server'] as const).map((via) => (
            <label key={via} className={formStyles.check}>
              <input
                type="radio"
                name="via"
                value={via}
                checked={form.via === via}
                onChange={() => {
                  setForm({ ...form, via })
                }}
              />
              {t.tools.vias[via]}
            </label>
          ))}
        </fieldset>
        {form.via === 'server' ? (
          <div className={formStyles.panelFields}>
            <FormField
              label={t.tools.serverPick}
              error={picked === OTHER ? undefined : serverError}
            >
              {(props) => (
                <select
                  {...props}
                  className={cx(inputClass, styles.mono)}
                  value={picked}
                  onChange={(event) => {
                    setServerChoice(event.target.value)
                  }}
                >
                  {configured.map((address) => (
                    <option key={address} value={address}>
                      {address}
                    </option>
                  ))}
                  {/* Only an admin may ask a server that is not in the settings. */}
                  {isAdmin ? <option value={OTHER}>{t.tools.otherServer}</option> : null}
                </select>
              )}
            </FormField>
            {picked === OTHER ? (
              <FormField label={t.tools.serverAddress} hint={t.dns.ownHint} error={serverError}>
                {(props) => (
                  <input
                    {...props}
                    className={cx(inputClass, styles.mono)}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="tls://9.9.9.9#dns.quad9.net"
                    value={otherServer}
                    onChange={(event) => {
                      setOtherServer(event.target.value)
                    }}
                  />
                )}
              </FormField>
            ) : null}
          </div>
        ) : null}
        {lookup.error && !fieldError && !errors.server ? (
          <p className={formStyles.formError} role="alert">
            {formErrorText(lookup.error, t)}
          </p>
        ) : null}
        <div className={formStyles.panelActions}>
          <Button type="submit" variant="primary" disabled={lookup.isPending}>
            {lookup.isPending ? t.tools.running : t.tools.run}
          </Button>
        </div>
      </form>
      {lookup.data ? (
        <div className={styles.toolResult}>
          <LookupView result={lookup.data} asked={lookup.variables} />
        </div>
      ) : null}
    </Card>
  )
}

function LookupView({ result, asked }: { result: LookupResult; asked: LookupRequest }) {
  const { t, fmt } = useI18n()
  const columns: DataColumn<LookupResult['answers'][number]>[] = [
    {
      id: 'name',
      header: t.tools.columns.name,
      cell: (a) => <span className={styles.mono}>{a.name}</span>,
    },
    { id: 'type', header: t.tools.columns.type, cell: (a) => a.type },
    {
      id: 'ttl',
      header: t.tools.columns.ttl,
      align: 'end',
      priority: 'low',
      cell: (a) => fmt.number(a.ttl),
    },
    {
      id: 'data',
      header: t.tools.columns.data,
      cell: (a) => <span className={styles.mono}>{a.data}</span>,
    },
  ]
  return (
    <div className={formStyles.panel}>
      <Facts
        items={[
          [
            t.tools.rcode,
            <Badge key="rcode" tone={result.rcode === 'NOERROR' ? 'good' : 'warning'}>
              {result.rcode}
            </Badge>,
          ],
          [t.tools.server, result.server],
          [t.tools.time, fmt.ms(result.latencyMs)],
          [t.tools.dnssec, t.queries.dnssec[result.dnssec]],
          ...(result.blocked
            ? ([[t.tools.blockedBy, blockReasonText(result.blocked, t)]] as const)
            : []),
        ]}
      />
      {result.answers.length ? (
        <DataTable
          columns={columns}
          rows={result.answers}
          getRowId={(a) => `${a.type}-${a.data}`}
          caption={t.tools.answers(asked.name, asked.type ?? 'A')}
        />
      ) : (
        <p className={styles.muted}>{t.tools.noAnswers}</p>
      )}
    </div>
  )
}
