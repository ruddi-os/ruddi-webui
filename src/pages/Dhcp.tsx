// SPDX-License-Identifier: AGPL-3.0-or-later
// DHCP: the device can give out addresses in place of the router. It is off until
// the owner turns it on, needs a fixed address of its own in each network it
// serves, and stays silent while another DHCP server answers.
import { useMemo, useState, type ReactNode } from 'react'
import { Link, getRouteApi } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  dhcpHostsQuery,
  dhcpLeasesQuery,
  networkQuery,
  useChangeDhcp,
  useCheckDhcpServers,
  useDeleteDhcpHost,
  useDeleteDhcpScope,
  useForgetDhcpLease,
  useIsAdmin,
  useSaveDhcpHost,
  useSaveDhcpScope,
  dhcpQuery,
} from '../api/queries.ts'
import type {
  Dhcp,
  DhcpHost,
  DhcpLease,
  DhcpLeaseState,
  DhcpOption,
  DhcpOptionType,
  DhcpScope,
  DhcpScopeState,
  Network,
  UnknownDevice,
} from '../api/types.ts'
import { DataTable, type DataColumn } from '../components/DataTable.tsx'
import {
  ActionError,
  ConfirmButton,
  EditPanel,
  FormField,
  ReadOnlyNote,
  RemoveButton,
  RowActions,
  SectionTabs,
  Switch,
} from '../components/forms.tsx'
import formStyles from '../components/forms.module.css'
import { inputClass } from '../components/inputClass.ts'
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Facts,
  Loading,
  PageHeader,
  type Tone,
} from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import type { Messages } from '../i18n/types.ts'
import { cx } from '../lib/cx.ts'
import { isMac, joinList, localName, splitList, suggestScope } from '../lib/dhcp.ts'
import { fieldErrors } from '../lib/errors.ts'
import { parseCidr, parseIpv4 } from '../lib/net.ts'
import { useEditor } from '../lib/useEditor.ts'
import styles from './pages.module.css'
import { GuideSection } from './dhcp/GuideSection.tsx'

const route = getRouteApi('/_app/dhcp')

const OPTION_TYPES: readonly DhcpOptionType[] = ['text', 'ip', 'hex', 'bool', 'u8', 'u16', 'u32']

const scopeTone: Record<DhcpScopeState, Tone> = {
  active: 'good',
  checking: 'neutral',
  other_server: 'warning',
  no_interface: 'critical',
  no_link: 'warning',
  no_address: 'warning',
  failed: 'critical',
}

const leaseTone: Record<DhcpLeaseState, Tone> = {
  active: 'good',
  expired: 'neutral',
  conflict: 'warning',
}

/** A known device as the editor opens it: new ones may come with a MAC and a name. */
interface HostDraft {
  id: string | null
  mac: string
  name: string
  ip: string
}

export function DhcpPage() {
  const { t } = useI18n()
  const isAdmin = useIsAdmin()
  const dhcp = useQuery(dhcpQuery)
  const hostEditor = useEditor<HostDraft>()
  const { tab = 'server' } = route.useSearch()
  const d = dhcp.data
  const tabs = (['server', 'guide'] as const).map((id) => {
    const search: Record<string, string> = id === 'server' ? {} : { tab: id }
    return { label: t.dhcp.tabs[id], to: '/dhcp', search, active: id === tab }
  })

  return (
    <div className={styles.stack}>
      <PageHeader title={t.dhcp.title} subtitle={t.dhcp.subtitle} />
      <SectionTabs label={t.dhcp.sections} items={tabs} />
      {isAdmin || tab === 'guide' ? null : <ReadOnlyNote />}
      {d && tab === 'guide' ? (
        <GuideSection dhcp={d} />
      ) : d ? (
        <>
          <ServerCard dhcp={d} isAdmin={isAdmin} />
          <NetworksCard dhcp={d} isAdmin={isAdmin} />
          {d.unknownDevices.length ? (
            <UnknownCard
              devices={d.unknownDevices}
              isAdmin={isAdmin}
              onAdd={(u) => {
                hostEditor.open({ id: null, mac: u.mac, name: localName(u.hostname) ?? '', ip: '' })
              }}
            />
          ) : null}
          <DevicesCard isAdmin={isAdmin} editor={hostEditor} />
          <LeasesCard dhcp={d} isAdmin={isAdmin} />
        </>
      ) : dhcp.isError ? (
        <Card>
          <ErrorState error={dhcp.error} onRetry={() => void dhcp.refetch()} />
        </Card>
      ) : (
        <Loading />
      )}
    </div>
  )
}

function ConnectionLink() {
  const { t } = useI18n()
  return <Link to="/network">{t.dhcp.openConnection}</Link>
}

function ServerCard({ dhcp, isAdmin }: { dhcp: Dhcp; isAdmin: boolean }) {
  const { t } = useI18n()
  const change = useChangeDhcp()
  const noNetwork = dhcp.scopes.length === 0
  const loose = dhcp.scopes.some((s) => s.deviceAddressFixed === false)

  const state = !dhcp.enabled ? (
    <Badge tone="neutral">{t.dhcp.stateOff}</Badge>
  ) : dhcp.running ? (
    <Badge tone="good">{t.dhcp.stateOn}</Badge>
  ) : (
    <Badge tone="neutral">{t.dhcp.stateStarting}</Badge>
  )

  // Keys keep the two questions apart: an answered "turn on" must not ask "turn off".
  const actions = !isAdmin ? undefined : dhcp.enabled ? (
    <ConfirmButton
      key="off"
      label={t.dhcp.turnOff}
      question={t.dhcp.turnOffQuestion}
      confirmLabel={t.dhcp.turnOffYes}
      confirmVariant="danger"
      variant="ghost"
      size="small"
      pending={change.isPending}
      onConfirm={() => {
        change.mutate({ enabled: false })
      }}
    />
  ) : (
    <ConfirmButton
      key="on"
      label={t.dhcp.turnOn}
      question={t.dhcp.turnOnQuestion}
      confirmLabel={t.dhcp.turnOnYes}
      size="small"
      pending={change.isPending}
      disabled={noNetwork || loose}
      onConfirm={() => {
        change.mutate({ enabled: true })
      }}
    />
  )

  return (
    <Card title={t.dhcp.server} actions={actions}>
      <div className={styles.cardStack}>
        <Facts
          items={[
            [t.dhcp.state, state],
            // Only for a range split between two servers: out of the way until DHCP is on.
            ...(dhcp.enabled || dhcp.ignoreOtherServers
              ? [
                  [
                    t.dhcp.otherServers,
                    isAdmin ? (
                      <span className={styles.lines}>
                        <Switch
                          label={t.dhcp.otherServersSwitch}
                          checked={dhcp.ignoreOtherServers}
                          disabled={change.isPending}
                          onChange={(on) => {
                            change.mutate({ ignoreOtherServers: on })
                          }}
                        />
                        <span className={cx(styles.small, styles.muted)}>
                          {t.dhcp.otherServersHint}
                        </span>
                      </span>
                    ) : dhcp.ignoreOtherServers ? (
                      t.common.on
                    ) : (
                      t.common.off
                    ),
                  ] as const,
                ]
              : []),
          ]}
        />
        {dhcp.enabled ? null : (
          <p>
            {t.dhcp.offNote}{' '}
            <Link to="/dhcp" search={{ tab: 'guide' }}>
              {t.dhcp.openGuide}
            </Link>
          </p>
        )}
        <ActionError error={change.error} />
        {change.isError && loose ? <ConnectionLink /> : null}
      </div>
    </Card>
  )
}

function NetworksCard({ dhcp, isAdmin }: { dhcp: Dhcp; isAdmin: boolean }) {
  const { t } = useI18n()
  const editor = useEditor<DhcpScope>()
  const remove = useDeleteDhcpScope()
  const check = useCheckDhcpServers()
  return (
    <>
      {editor.editing ? (
        <ScopeEditor
          scope={editor.editing === 'new' ? null : editor.editing}
          others={dhcp.scopes.filter((s) => s !== editor.editing)}
          onDone={editor.close}
        />
      ) : null}
      <Card
        title={t.dhcp.networks}
        actions={
          isAdmin ? (
            <Button
              size="small"
              variant={dhcp.scopes.length ? 'ghost' : 'primary'}
              onClick={() => {
                editor.open('new')
              }}
            >
              {t.dhcp.addNetwork}
            </Button>
          ) : null
        }
      >
        <ActionError error={remove.error ?? check.error} />
        {dhcp.scopes.length === 0 ? <p className={styles.muted}>{t.dhcp.noNetworks}</p> : null}
        <div className={styles.scopes}>
          {dhcp.scopes.map((scope) => (
            <ScopeView
              key={scope.name}
              scope={scope}
              dhcp={dhcp}
              actions={
                isAdmin ? (
                  <RowActions>
                    <Button
                      size="small"
                      variant="ghost"
                      aria-label={t.dhcp.changeNetwork(scope.name)}
                      onClick={() => {
                        editor.open(scope)
                      }}
                    >
                      {t.common.edit}
                    </Button>
                    <RemoveButton
                      name={scope.name}
                      pending={remove.isPending && remove.variables === scope.name}
                      onConfirm={() => {
                        remove.mutate(scope.name)
                      }}
                    />
                  </RowActions>
                ) : null
              }
              lookAgain={
                isAdmin ? (
                  <Button
                    size="small"
                    disabled={check.isPending}
                    onClick={() => {
                      check.mutate()
                    }}
                  >
                    {t.dhcp.lookAgain}
                  </Button>
                ) : null
              }
            />
          ))}
        </div>
      </Card>
    </>
  )
}

function interfaceText(name: string, t: Messages) {
  return t.dhcp.interfaces[name] ?? name
}

function ScopeView({
  scope,
  dhcp,
  actions,
  lookAgain,
}: {
  scope: DhcpScope
  dhcp: Dhcp
  actions: ReactNode
  lookAgain: ReactNode
}) {
  const { t, fmt } = useI18n()
  const status = scope.status
  const state = !dhcp.enabled ? (
    <Badge tone="neutral">{t.dhcp.stateOff}</Badge>
  ) : status ? (
    <Badge tone={scopeTone[status.state]}>{t.dhcp.states[status.state]}</Badge>
  ) : (
    <Badge tone="neutral">{t.dhcp.stateStarting}</Badge>
  )
  const servers = (list: readonly string[]) =>
    list.length ? <span className={styles.mono}>{joinList(list)}</span> : t.dhcp.thisDevice
  const own =
    scope.deviceAddressFixed === false ? (
      <span className={styles.lines}>
        <span>{t.dhcp.ownLoose}</span>
        <ConnectionLink />
      </span>
    ) : status?.serverIp || scope.deviceAddressFixed ? (
      <span>
        {status?.serverIp ? <span className={styles.mono}>{status.serverIp}</span> : null}{' '}
        {scope.deviceAddressFixed ? <Badge tone="patina">{t.dhcp.fixedYes}</Badge> : null}
      </span>
    ) : null
  return (
    <section className={styles.scope} aria-labelledby={`scope-${scope.name}`}>
      <header className={styles.scopeHeader}>
        <h3 id={`scope-${scope.name}`}>
          {t.dhcp.networkTitle(interfaceText(scope.interface, t), scope.subnet)}
        </h3>
        {actions}
      </header>
      {status?.state === 'other_server' ? (
        <div className={styles.warningBox} role="status">
          <p>
            {t.dhcp.otherServerHelp(joinList(status.otherServers) || t.dhcp.states.other_server)}
          </p>
          {lookAgain}
        </div>
      ) : null}
      {status?.poolFull ? <p className={styles.warningBox}>{t.dhcp.poolFull}</p> : null}
      <Facts
        items={[
          [t.dhcp.facts.state, state],
          [
            t.dhcp.facts.range,
            <span key="range" className={styles.mono}>
              {t.dhcp.rangeText(scope.rangeStart, scope.rangeEnd)}
            </span>,
          ],
          ...(status
            ? [
                [
                  t.dhcp.facts.inUse,
                  `${t.dhcp.inUseCount(fmt.number(status.poolUsed), fmt.number(status.poolSize))}${
                    status.fixedUsed ? ` ${t.dhcp.fixedCount(fmt.number(status.fixedUsed))}` : ''
                  }`,
                ] as const,
              ]
            : []),
          ...(scope.exclude.length
            ? [
                [
                  t.dhcp.facts.exclude,
                  <span key="x" className={styles.mono}>
                    {joinList(scope.exclude)}
                  </span>,
                ] as const,
              ]
            : []),
          [
            t.dhcp.facts.router,
            scope.router ? <span className={styles.mono}>{scope.router}</span> : t.common.none,
          ],
          [t.dhcp.facts.dns, servers(scope.dnsServers)],
          [t.dhcp.facts.domain, scope.domain ?? t.dhcp.localDomain],
          [
            t.dhcp.facts.lease,
            t.dhcp.leaseChoices.find(([seconds]) => seconds === scope.leaseSeconds)?.[1] ??
              fmt.duration(scope.leaseSeconds),
          ],
          [t.dhcp.facts.knownOnly, scope.knownClientsOnly ? t.common.yes : t.common.no],
          ...(own ? [[t.dhcp.facts.ownAddress, own] as const] : []),
        ]}
      />
    </section>
  )
}

interface ScopeForm {
  name: string
  interface: string
  otherInterface: string
  subnet: string
  rangeStart: string
  rangeEnd: string
  router: string
  noRouter: boolean
  dnsServers: string
  domain: string
  leaseSeconds: number
  exclude: string
  knownClientsOnly: boolean
  search: string
  ntpServers: string
  rapidCommit: boolean
  options: DhcpOption[]
}

function scopeForm(
  scope: DhcpScope | null,
  network: Network | undefined,
  others: DhcpScope[],
): ScopeForm {
  if (scope) {
    const known = scope.interface === 'ethernet' || scope.interface === 'wifi'
    return {
      name: scope.name,
      interface: known ? scope.interface : 'other',
      otherInterface: known ? '' : scope.interface,
      subnet: scope.subnet,
      rangeStart: scope.rangeStart,
      rangeEnd: scope.rangeEnd,
      router: scope.router ?? '',
      noRouter: scope.router === null,
      dnsServers: joinList(scope.dnsServers),
      domain: scope.domain ?? '',
      leaseSeconds: scope.leaseSeconds,
      exclude: joinList(scope.exclude),
      knownClientsOnly: scope.knownClientsOnly,
      search: joinList(scope.search),
      ntpServers: joinList(scope.ntpServers),
      rapidCommit: scope.rapidCommit,
      options: scope.options,
    }
  }
  const s = suggestScope(network, others)
  return {
    ...s,
    otherInterface: '',
    noRouter: false,
    dnsServers: '',
    domain: '',
    leaseSeconds: 86_400,
    exclude: '',
    knownClientsOnly: false,
    search: '',
    ntpServers: '',
    rapidCommit: true,
    options: [],
  }
}

function ScopeEditor({
  scope,
  others,
  onDone,
}: {
  scope: DhcpScope | null
  others: DhcpScope[]
  onDone: () => void
}) {
  const { t, fmt } = useI18n()
  const save = useSaveDhcpScope()
  const network = useQuery(networkQuery)
  const [form, setForm] = useState<ScopeForm>(() => scopeForm(scope, network.data, others))
  const [checked, setChecked] = useState(false)
  const set = (patch: Partial<ScopeForm>) => {
    setForm((f) => ({ ...f, ...patch }))
  }
  const addresses = (text: string) => splitList(text).every((a) => parseIpv4(a))
  const local = {
    name: form.name.trim() ? undefined : t.dhcp.needName,
    subnet: parseCidr(form.subnet) ? undefined : t.dhcp.needSubnet,
    rangeStart: parseIpv4(form.rangeStart.trim()) ? undefined : t.dhcp.needAddress,
    rangeEnd: parseIpv4(form.rangeEnd.trim()) ? undefined : t.dhcp.needAddress,
    router: form.noRouter || parseIpv4(form.router.trim()) ? undefined : t.dhcp.needAddress,
    dnsServers: addresses(form.dnsServers) ? undefined : t.dhcp.needAddresses,
    ntpServers: addresses(form.ntpServers) ? undefined : t.dhcp.needAddresses,
  }
  const server = fieldErrors(save.error)
  const shown = (field: keyof typeof local) => (checked ? local[field] : undefined) ?? server[field]
  const leaseChoices = t.dhcp.leaseChoices.some(([s]) => s === form.leaseSeconds)
    ? t.dhcp.leaseChoices
    : [...t.dhcp.leaseChoices, [form.leaseSeconds, fmt.duration(form.leaseSeconds)] as const]

  const text = (
    field: keyof ScopeForm & keyof typeof local,
    label: string,
    hint?: string,
    extra: { optional?: boolean; wide?: boolean } = {},
  ) => (
    <div className={extra.wide ? formStyles.wide : undefined}>
      <FormField label={label} hint={hint} error={shown(field)} optional={extra.optional}>
        {(props) => (
          <input
            {...props}
            className={cx(inputClass, styles.mono)}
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

  return (
    <EditPanel
      title={scope ? t.dhcp.changeNetwork(scope.name) : t.dhcp.addNetwork}
      error={save.error}
      pending={save.isPending}
      submitLabel={scope ? undefined : t.common.add}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (Object.values(local).some(Boolean)) return
        save.mutate(
          {
            name: scope?.name ?? null,
            body: {
              name: form.name.trim(),
              interface: form.interface === 'other' ? form.otherInterface.trim() : form.interface,
              subnet: form.subnet.trim(),
              rangeStart: form.rangeStart.trim(),
              rangeEnd: form.rangeEnd.trim(),
              router: form.noRouter ? null : form.router.trim(),
              dnsServers: splitList(form.dnsServers),
              domain: form.domain.trim() || null,
              leaseSeconds: form.leaseSeconds,
              exclude: splitList(form.exclude),
              knownClientsOnly: form.knownClientsOnly,
              search: splitList(form.search),
              ntpServers: splitList(form.ntpServers),
              rapidCommit: form.rapidCommit,
              options: form.options.map((o) => ({ ...o, value: o.value.trim() })),
            },
          },
          { onSuccess: onDone },
        )
      }}
    >
      {text('name', t.dhcp.name, t.dhcp.nameHint)}
      <FormField label={t.dhcp.interface} error={server.interface}>
        {(props) => (
          <select
            {...props}
            className={inputClass}
            value={form.interface}
            onChange={(event) => {
              set({ interface: event.target.value })
            }}
          >
            <option value="ethernet">{t.dhcp.interfaces.ethernet}</option>
            <option value="wifi">{t.dhcp.interfaces.wifi}</option>
            <option value="other">{t.dhcp.otherInterface}</option>
          </select>
        )}
      </FormField>
      {form.interface === 'other' ? (
        <FormField
          label={t.dhcp.interfaceName}
          hint={t.dhcp.interfaceNameHint}
          error={server.interface}
        >
          {(props) => (
            <input
              {...props}
              className={cx(inputClass, styles.mono)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={15}
              value={form.otherInterface}
              onChange={(event) => {
                set({ otherInterface: event.target.value })
              }}
            />
          )}
        </FormField>
      ) : null}
      {text('subnet', t.dhcp.subnet, t.dhcp.subnetHint)}
      {text('rangeStart', t.dhcp.rangeStart)}
      {text('rangeEnd', t.dhcp.rangeEnd)}
      <div className={styles.lines}>
        {form.noRouter ? null : text('router', t.dhcp.router, t.dhcp.routerHint)}
        <label className={formStyles.check}>
          <input
            type="checkbox"
            checked={form.noRouter}
            onChange={(event) => {
              set({ noRouter: event.target.checked })
            }}
          />
          {t.dhcp.noRouter}
        </label>
      </div>
      <FormField label={t.dhcp.lease} hint={t.dhcp.leaseHint} error={server.leaseSeconds}>
        {(props) => (
          <select
            {...props}
            className={inputClass}
            value={form.leaseSeconds}
            onChange={(event) => {
              set({ leaseSeconds: Number(event.target.value) })
            }}
          >
            {leaseChoices.map(([seconds, label]) => (
              <option key={seconds} value={seconds}>
                {label}
              </option>
            ))}
          </select>
        )}
      </FormField>
      {text('dnsServers', t.dhcp.dnsServers, t.dhcp.dnsServersHint, { optional: true })}
      <FormField label={t.dhcp.domain} hint={t.dhcp.domainHint} error={server.domain} optional>
        {(props) => (
          <input
            {...props}
            className={cx(inputClass, styles.mono)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={form.domain}
            onChange={(event) => {
              set({ domain: event.target.value })
            }}
          />
        )}
      </FormField>
      <div className={formStyles.wide}>
        <FormField label={t.dhcp.exclude} hint={t.dhcp.excludeHint} error={server.exclude} optional>
          {(props) => (
            <input
              {...props}
              className={cx(inputClass, styles.mono)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={form.exclude}
              onChange={(event) => {
                set({ exclude: event.target.value })
              }}
            />
          )}
        </FormField>
      </div>
      <div className={cx(formStyles.wide, styles.lines)}>
        <label className={formStyles.check}>
          <input
            type="checkbox"
            checked={form.knownClientsOnly}
            onChange={(event) => {
              set({ knownClientsOnly: event.target.checked })
            }}
          />
          {t.dhcp.knownOnly}
        </label>
        <span className={cx(styles.small, styles.muted)}>{t.dhcp.knownOnlyHint}</span>
      </div>
      <details className={cx(formStyles.wide, styles.more)} open={hasMore(scope) || undefined}>
        <summary>{t.dhcp.more}</summary>
        <div className={formStyles.panelFields}>
          <FormField label={t.dhcp.search} hint={t.dhcp.searchHint} error={server.search} optional>
            {(props) => (
              <input
                {...props}
                className={cx(inputClass, styles.mono)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={form.search}
                onChange={(event) => {
                  set({ search: event.target.value })
                }}
              />
            )}
          </FormField>
          {text('ntpServers', t.dhcp.ntpServers, t.dhcp.ntpServersHint, { optional: true })}
          <div className={cx(formStyles.wide, styles.lines)}>
            <label className={formStyles.check}>
              <input
                type="checkbox"
                checked={form.rapidCommit}
                onChange={(event) => {
                  set({ rapidCommit: event.target.checked })
                }}
              />
              {t.dhcp.rapidCommit}
            </label>
            <span className={cx(styles.small, styles.muted)}>{t.dhcp.rapidCommitHint}</span>
          </div>
          <OptionsField
            options={form.options}
            error={server.options}
            onChange={(options) => {
              set({ options })
            }}
          />
        </div>
      </details>
    </EditPanel>
  )
}

function hasMore(scope: DhcpScope | null) {
  return Boolean(
    scope &&
    (scope.search.length || scope.ntpServers.length || scope.options.length || !scope.rapidCommit),
  )
}

/** Extra DHCP options as rows of code, type and value. */
function OptionsField({
  options,
  error,
  onChange,
}: {
  options: DhcpOption[]
  error: string | undefined
  onChange: (options: DhcpOption[]) => void
}) {
  const { t } = useI18n()
  const put = (at: number, patch: Partial<DhcpOption>) => {
    onChange(options.map((o, i) => (i === at ? { ...o, ...patch } : o)))
  }
  return (
    <fieldset className={cx(formStyles.groups, formStyles.wide)}>
      <legend className={formStyles.label}>{t.dhcp.options}</legend>
      <span className={formStyles.hint}>{t.dhcp.optionsHint}</span>
      {options.map((o, i) => {
        const n = i + 1
        return (
          <div key={i} className={styles.optionRow}>
            <input
              className={cx(inputClass, styles.optionCode)}
              inputMode="numeric"
              aria-label={t.dhcp.optionCode(n)}
              value={Number.isNaN(o.code) ? '' : o.code}
              onChange={(event) => {
                put(i, { code: Number.parseInt(event.target.value, 10) })
              }}
            />
            <select
              className={inputClass}
              aria-label={t.dhcp.optionType(n)}
              value={o.type}
              onChange={(event) => {
                put(i, { type: event.target.value as DhcpOptionType })
              }}
            >
              {OPTION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t.dhcp.optionTypes[type]}
                </option>
              ))}
            </select>
            <input
              className={cx(inputClass, styles.mono)}
              aria-label={t.dhcp.optionValue(n)}
              autoComplete="off"
              spellCheck={false}
              value={o.value}
              onChange={(event) => {
                put(i, { value: event.target.value })
              }}
            />
            <Button
              size="small"
              variant="ghost"
              aria-label={t.dhcp.removeOption(n)}
              onClick={() => {
                onChange(options.filter((_, j) => j !== i))
              }}
            >
              {t.common.remove}
            </Button>
          </div>
        )
      })}
      {error ? <span className={formStyles.fieldError}>{error}</span> : null}
      <span>
        <Button
          size="small"
          onClick={() => {
            onChange([...options, { code: Number.NaN, type: 'text', value: '' }])
          }}
        >
          {t.dhcp.addOption}
        </Button>
      </span>
    </fieldset>
  )
}

function UnknownCard({
  devices,
  isAdmin,
  onAdd,
}: {
  devices: UnknownDevice[]
  isAdmin: boolean
  onAdd: (device: UnknownDevice) => void
}) {
  const { t, fmt } = useI18n()
  const columns = useMemo<DataColumn<UnknownDevice>[]>(() => {
    const base: DataColumn<UnknownDevice>[] = [
      {
        id: 'device',
        header: t.dhcp.columns.device,
        cell: (u) => (
          <span className={styles.cellStack}>
            <span>{u.hostname ?? t.dhcp.noName}</span>
            <span>{t.dhcp.lastAsked(fmt.relative(u.lastSeen))}</span>
          </span>
        ),
      },
      {
        id: 'mac',
        header: t.dhcp.columns.mac,
        cell: (u) => <span className={styles.mono}>{u.mac}</span>,
      },
    ]
    if (!isAdmin) return base
    return [
      ...base,
      {
        id: 'actions',
        header: t.common.actions,
        align: 'end',
        cell: (u) => (
          <Button
            size="small"
            variant="ghost"
            aria-label={t.dhcp.addLabel(u.hostname ?? u.mac)}
            onClick={() => {
              onAdd(u)
            }}
          >
            {t.dhcp.add}
          </Button>
        ),
      },
    ]
  }, [t, fmt, isAdmin, onAdd])
  return (
    <Card title={t.dhcp.unknown} flush>
      <p className={cx(styles.muted, styles.small, styles.cardNote)}>{t.dhcp.unknownIntro}</p>
      <DataTable
        columns={columns}
        rows={devices}
        getRowId={(u) => u.mac}
        caption={t.dhcp.unknown}
      />
    </Card>
  )
}

function DevicesCard({
  isAdmin,
  editor,
}: {
  isAdmin: boolean
  editor: ReturnType<typeof useEditor<HostDraft>>
}) {
  const { t } = useI18n()
  const hosts = useQuery(dhcpHostsQuery)
  const remove = useDeleteDhcpHost()
  const columns = useMemo<DataColumn<DhcpHost>[]>(() => {
    const base: DataColumn<DhcpHost>[] = [
      {
        id: 'name',
        header: t.dhcp.columns.name,
        cell: (h) =>
          h.name ? (
            <span className={styles.mono}>{h.name}</span>
          ) : (
            <span className={styles.muted}>{t.dhcp.sentName}</span>
          ),
      },
      {
        id: 'mac',
        header: t.dhcp.columns.mac,
        priority: 'low',
        cell: (h) => <span className={styles.mono}>{h.mac}</span>,
      },
      {
        id: 'ip',
        header: t.dhcp.columns.fixedAddress,
        cell: (h) =>
          h.ip ? (
            <span className={styles.mono}>{h.ip}</span>
          ) : (
            <span className={styles.muted}>{t.dhcp.fromRange}</span>
          ),
      },
    ]
    if (!isAdmin) return base
    return [
      ...base,
      {
        id: 'actions',
        header: t.common.actions,
        align: 'end',
        cell: (h) => (
          <RowActions>
            <Button
              size="small"
              variant="ghost"
              aria-label={t.dhcp.editDevice(h.name ?? h.mac)}
              onClick={() => {
                editor.open({ id: h.id, mac: h.mac, name: h.name ?? '', ip: h.ip ?? '' })
              }}
            >
              {t.common.edit}
            </Button>
            <RemoveButton
              name={h.name ?? h.mac}
              pending={remove.isPending && remove.variables === h.id}
              onConfirm={() => {
                remove.mutate(h.id)
              }}
            />
          </RowActions>
        ),
      },
    ]
  }, [t, isAdmin, remove, editor])

  return (
    <>
      {editor.editing ? (
        <HostEditor
          draft={editor.editing === 'new' ? null : editor.editing}
          onDone={editor.close}
        />
      ) : null}
      <Card
        title={t.dhcp.devices}
        actions={
          isAdmin ? (
            <Button
              size="small"
              variant="ghost"
              onClick={() => {
                editor.open('new')
              }}
            >
              {t.dhcp.addDevice}
            </Button>
          ) : null
        }
        flush
      >
        <p className={cx(styles.muted, styles.small, styles.cardNote)}>{t.dhcp.devicesIntro}</p>
        <ActionError error={remove.error} />
        {hosts.data ? (
          <DataTable
            columns={columns}
            rows={hosts.data.items}
            getRowId={(h) => h.id}
            caption={t.dhcp.devices}
            empty={t.dhcp.noDevices}
          />
        ) : hosts.isError ? (
          <ErrorState error={hosts.error} onRetry={() => void hosts.refetch()} />
        ) : (
          <Loading />
        )}
      </Card>
    </>
  )
}

function HostEditor({ draft, onDone }: { draft: HostDraft | null; onDone: () => void }) {
  const { t } = useI18n()
  const save = useSaveDhcpHost()
  const [form, setForm] = useState({
    mac: draft?.mac ?? '',
    name: draft?.name ?? '',
    ip: draft?.ip ?? '',
  })
  const [checked, setChecked] = useState(false)
  const local = {
    mac: isMac(form.mac) ? undefined : t.dhcp.needMac,
    name: form.name.trim() || form.ip.trim() ? undefined : t.dhcp.needNameOrAddress,
    ip: !form.ip.trim() || parseIpv4(form.ip.trim()) ? undefined : t.dhcp.needAddress,
  }
  const server = fieldErrors(save.error)
  const shown = (field: keyof typeof local) => (checked ? local[field] : undefined) ?? server[field]
  const editing = draft?.id ?? null
  const field = (key: keyof typeof form, label: string, hint: string, optional: boolean) => (
    <FormField label={label} hint={hint} error={shown(key)} optional={optional}>
      {(props) => (
        <input
          {...props}
          className={cx(inputClass, styles.mono)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={form[key]}
          onChange={(event) => {
            setForm({ ...form, [key]: event.target.value })
          }}
        />
      )}
    </FormField>
  )
  return (
    <EditPanel
      title={
        editing
          ? t.dhcp.editDevice([draft?.name, draft?.mac].find(Boolean) ?? '')
          : t.dhcp.addDevice
      }
      error={save.error}
      pending={save.isPending}
      submitLabel={editing ? undefined : t.common.add}
      onCancel={onDone}
      onSubmit={() => {
        setChecked(true)
        if (local.mac ?? local.name ?? local.ip) return
        save.mutate(
          {
            id: editing,
            body: {
              mac: form.mac.trim(),
              name: form.name.trim() || null,
              ip: form.ip.trim() || null,
            },
          },
          { onSuccess: onDone },
        )
      }}
    >
      {field('mac', t.dhcp.mac, t.dhcp.macHint, false)}
      {field('name', t.dhcp.deviceName, t.dhcp.deviceNameHint, true)}
      {field('ip', t.dhcp.fixedAddress, t.dhcp.fixedAddressHint, true)}
    </EditPanel>
  )
}

function LeasesCard({ dhcp, isAdmin }: { dhcp: Dhcp; isAdmin: boolean }) {
  const { t, fmt } = useI18n()
  const serving = dhcp.scopes.filter((s) => s.status?.state === 'active').length
  const leases = useQuery({ ...dhcpLeasesQuery(serving), enabled: dhcp.enabled })
  const hosts = useQuery(dhcpHostsQuery)
  const keep = useSaveDhcpHost()
  const forget = useForgetDhcpLease()

  const columns = useMemo<DataColumn<DhcpLease>[]>(() => {
    const deviceName = (l: DhcpLease) => l.name ?? l.hostname ?? l.mac
    const base: DataColumn<DhcpLease>[] = [
      {
        id: 'ip',
        header: t.dhcp.columns.address,
        cell: (l) => <span className={styles.mono}>{l.ip}</span>,
      },
      {
        id: 'device',
        header: t.dhcp.columns.device,
        cell: (l) => (
          <span className={styles.cellStack}>
            <span>
              {l.name ?? l.hostname ?? <span className={styles.muted}>{t.dhcp.noName}</span>}{' '}
              {l.fixed ? <Badge tone="patina">{t.dhcp.fixed}</Badge> : null}
            </span>
            {l.vendorClass ? <span>{l.vendorClass}</span> : null}
          </span>
        ),
      },
      {
        id: 'mac',
        header: t.dhcp.columns.mac,
        priority: 'low',
        cell: (l) => <span className={styles.mono}>{l.mac}</span>,
      },
      {
        id: 'state',
        header: t.dhcp.columns.state,
        cell: (l) => <Badge tone={leaseTone[l.state]}>{t.dhcp.leaseStates[l.state]}</Badge>,
      },
      {
        id: 'ends',
        header: t.dhcp.columns.ends,
        priority: 'low',
        cell: (l) =>
          l.state === 'expired' ? t.dhcp.ended(fmt.relative(l.expires)) : fmt.relative(l.expires),
      },
    ]
    if (!isAdmin) return base
    return [
      ...base,
      {
        id: 'actions',
        header: t.common.actions,
        align: 'end',
        cell: (l) => (
          <RowActions>
            {l.fixed ? null : (
              <Button
                size="small"
                variant="ghost"
                aria-label={t.dhcp.keepLabel(l.ip, deviceName(l))}
                disabled={keep.isPending}
                onClick={() => {
                  // A device that is known by name already gets the address added.
                  const known = hosts.data?.items.find((h) => h.mac === l.mac)
                  keep.mutate({
                    id: known?.id ?? null,
                    body: {
                      mac: l.mac,
                      name: known?.name ?? localName(l.name ?? l.hostname),
                      ip: l.ip,
                    },
                  })
                }}
              >
                {t.dhcp.keep}
              </Button>
            )}
            <ConfirmButton
              label={t.dhcp.forget}
              accessibleLabel={t.dhcp.forgetLabel(l.ip)}
              question={t.dhcp.forgetQuestion(l.ip)}
              confirmLabel={t.dhcp.forgetYes}
              confirmVariant="danger"
              variant="ghost"
              size="small"
              pending={forget.isPending && forget.variables === l.ip}
              onConfirm={() => {
                forget.mutate(l.ip)
              }}
            />
          </RowActions>
        ),
      },
    ]
  }, [t, fmt, isAdmin, keep, forget, hosts.data])

  return (
    <Card title={t.dhcp.leases} flush>
      <ActionError error={keep.error ?? forget.error} />
      {!dhcp.enabled ? (
        <p className={cx(styles.muted, styles.cardNote, styles.cardEnd)}>{t.dhcp.leasesOff}</p>
      ) : leases.data ? (
        <DataTable
          columns={columns}
          rows={leases.data.items}
          getRowId={(l) => l.ip}
          caption={t.dhcp.leases}
          empty={t.dhcp.noLeases}
        />
      ) : leases.isError ? (
        <ErrorState error={leases.error} onRetry={() => void leases.refetch()} />
      ) : (
        <Loading />
      )}
    </Card>
  )
}
