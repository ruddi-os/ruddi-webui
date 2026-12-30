// SPDX-License-Identifier: AGPL-3.0-or-later
// Connection: the device's address on the wired port and on Wi-Fi. A change is
// tried first and undone by the device unless it is kept (see NetworkTrial).
import { useId, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { networkPageQuery, useIsAdmin, useUpdateEthernet, useUpdateWifi } from '../api/queries.ts'
import type { AddressingMode, Ethernet, LinkStatus, Wifi, WifiSecurity } from '../api/types.ts'
import { EditPanel, FormField, ReadOnlyNote } from '../components/forms.tsx'
import formStyles from '../components/forms.module.css'
import { inputClass } from '../components/inputClass.ts'
import { Badge, Button, Card, ErrorState, Facts, Loading, PageHeader } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'
import type { Messages } from '../i18n/types.ts'
import { cx } from '../lib/cx.ts'
import { fieldErrors } from '../lib/errors.ts'
import { parseCidr, parseIpv4, sameNetwork } from '../lib/net.ts'
import { useEditor } from '../lib/useEditor.ts'
import styles from './pages.module.css'

const SECURITIES: readonly WifiSecurity[] = ['wpa2-wpa3', 'wpa2', 'wpa3', 'open']

export function NetworkPage() {
  const { t } = useI18n()
  const isAdmin = useIsAdmin()
  const network = useQuery(networkPageQuery)
  const n = network.data
  // A second change waits until the first one is kept or undone.
  const onTrial = Boolean(n?.pending)

  return (
    <div className={styles.stack}>
      <PageHeader title={t.connection.title} subtitle={t.connection.subtitle} />
      {isAdmin ? null : <ReadOnlyNote />}
      {n ? (
        <>
          {isAdmin && onTrial ? (
            <p className={cx(styles.small, styles.muted)}>{t.connection.waitForTrial}</p>
          ) : null}
          <WiredCard ethernet={n.ethernet} canChange={isAdmin && !onTrial} />
          <WifiCard wifi={n.wifi} canChange={isAdmin && !onTrial} />
        </>
      ) : network.isError ? (
        <Card>
          <ErrorState error={network.error} onRetry={() => void network.refetch()} />
        </Card>
      ) : (
        <Loading />
      )}
    </div>
  )
}

function settingText(
  s: { mode: AddressingMode; address: string | null; gateway: string | null },
  t: Messages,
) {
  if (s.mode === 'dhcp' || !s.address) return t.connection.fromRouter
  return t.connection.fixed(s.gateway ? `${s.address} → ${s.gateway}` : s.address)
}

/** What an interface has now. */
function linkFacts(status: LinkStatus, t: Messages): (readonly [string, ReactNode])[] {
  const list = (items: string[]) =>
    items.length ? (
      <span className={cx(styles.lines, styles.mono)}>
        {items.map((a) => (
          <span key={a}>{a}</span>
        ))}
      </span>
    ) : (
      t.connection.none
    )
  return [
    [t.connection.address, list(status.addresses)],
    [
      t.connection.router,
      status.gateway ? <span className={styles.mono}>{status.gateway}</span> : t.connection.none,
    ],
    [t.connection.ipv6, list(status.ipv6Addresses)],
    [
      t.connection.mac,
      <span key="mac" className={styles.mono}>
        {status.mac ?? t.connection.none} ({status.device})
      </span>,
    ],
  ]
}

function WiredCard({ ethernet, canChange }: { ethernet: Ethernet; canChange: boolean }) {
  const { t } = useI18n()
  const editor = useEditor<true>()
  const status = ethernet.status
  if (!status) {
    return (
      <Card title={t.connection.wired}>
        <p className={styles.muted}>{t.connection.noWiredPort}</p>
      </Card>
    )
  }
  if (editor.editing) {
    return (
      <WiredEditor
        ethernet={ethernet}
        status={status}
        onCancel={editor.close}
        onSaved={editor.dismiss}
      />
    )
  }
  return (
    <Card
      title={t.connection.wired}
      actions={
        canChange ? (
          <Button
            size="small"
            aria-label={t.connection.changeWired}
            onClick={() => {
              editor.open(true)
            }}
          >
            {t.connection.change}
          </Button>
        ) : undefined
      }
    >
      <Facts
        items={[
          [
            t.connection.state,
            status.connected ? (
              <Badge tone="good">{t.connection.connected}</Badge>
            ) : (
              <Badge tone="warning">{t.connection.noCable}</Badge>
            ),
          ],
          [t.connection.setting, settingText(ethernet, t)],
          ...linkFacts(status, t),
        ]}
      />
    </Card>
  )
}

function WifiCard({ wifi, canChange }: { wifi: Wifi; canChange: boolean }) {
  const { t } = useI18n()
  const editor = useEditor<true>()
  const status = wifi.status
  if (!status) {
    return (
      <Card title={t.connection.wifi}>
        <p className={styles.muted}>{t.connection.noWifi}</p>
      </Card>
    )
  }
  if (editor.editing) {
    return <WifiEditor wifi={wifi} onCancel={editor.close} onSaved={editor.dismiss} />
  }
  const state = !wifi.enabled ? (
    <Badge tone="neutral">{t.connection.off}</Badge>
  ) : status.connected ? (
    <Badge tone="good">{t.connection.connected}</Badge>
  ) : (
    <Badge tone="warning">{t.connection.notConnected}</Badge>
  )
  return (
    <Card
      title={t.connection.wifi}
      actions={
        canChange ? (
          <Button
            size="small"
            aria-label={t.connection.changeWifi}
            onClick={() => {
              editor.open(true)
            }}
          >
            {t.connection.change}
          </Button>
        ) : undefined
      }
    >
      <Facts
        items={[
          [t.connection.state, state],
          ...(wifi.enabled
            ? [
                [t.connection.network, wifi.ssid ?? t.connection.none] as const,
                [t.connection.setting, settingText(wifi, t)] as const,
                ...linkFacts(status, t),
              ]
            : []),
        ]}
      />
    </Card>
  )
}

interface AddressForm {
  mode: AddressingMode
  address: string
  gateway: string
  ipv6Slaac: boolean
}

/** Local checks for a fixed address; the device checks the rest. */
function addressProblems(form: AddressForm, t: Messages) {
  if (form.mode !== 'static') return { address: undefined, gateway: undefined }
  const address = parseCidr(form.address) ? undefined : t.connection.badAddress
  const gateway = !parseIpv4(form.gateway.trim())
    ? t.connection.badRouter
    : !address && !sameNetwork(form.address, form.gateway)
      ? t.connection.routerOutside
      : undefined
  return { address, gateway }
}

const addressBody = (form: AddressForm) =>
  form.mode === 'static'
    ? {
        mode: form.mode,
        address: form.address.trim(),
        gateway: form.gateway.trim(),
        ipv6Slaac: form.ipv6Slaac,
      }
    : { mode: form.mode, ipv6Slaac: form.ipv6Slaac }

/** From the router or fixed, the fixed address and the router, and IPv6. */
function AddressFields({
  form,
  setForm,
  errors,
  current,
}: {
  form: AddressForm
  setForm: (form: AddressForm) => void
  errors: { address?: string; gateway?: string }
  current: LinkStatus | null
}) {
  const { t } = useI18n()
  const id = useId()
  const now = current?.addresses[0]
  return (
    <>
      <fieldset className={cx(styles.choices, formStyles.wide)}>
        <legend className={formStyles.label}>{t.connection.addressing}</legend>
        {(['dhcp', 'static'] as const).map((m) => (
          <div key={m} className={styles.choice}>
            <input
              type="radio"
              id={`${id}-${m}`}
              name={id}
              value={m}
              checked={form.mode === m}
              aria-describedby={`${id}-${m}-hint`}
              onChange={() => {
                setForm({ ...form, mode: m })
              }}
            />
            <label htmlFor={`${id}-${m}`} className={styles.choiceName}>
              {t.connection.modes[m]}
            </label>
            <span id={`${id}-${m}-hint`} className={cx(styles.small, styles.muted)}>
              {t.connection.modeHints[m]}
            </span>
          </div>
        ))}
      </fieldset>
      {form.mode === 'static' ? (
        <>
          <FormField
            label={t.connection.addressField}
            hint={t.connection.addressHint}
            error={errors.address}
          >
            {(props) => (
              <input
                {...props}
                className={cx(inputClass, styles.mono)}
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={form.address}
                onChange={(event) => {
                  setForm({ ...form, address: event.target.value })
                }}
              />
            )}
          </FormField>
          <FormField
            label={t.connection.routerField}
            hint={t.connection.routerHint}
            error={errors.gateway}
          >
            {(props) => (
              <input
                {...props}
                className={cx(inputClass, styles.mono)}
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={form.gateway}
                onChange={(event) => {
                  setForm({ ...form, gateway: event.target.value })
                }}
              />
            )}
          </FormField>
          {now ? (
            <div className={formStyles.wide}>
              <Button
                size="small"
                onClick={() => {
                  setForm({ ...form, address: now, gateway: current.gateway ?? form.gateway })
                }}
              >
                {t.connection.useCurrent} ({now})
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      <label className={cx(formStyles.check, formStyles.wide)}>
        <input
          type="checkbox"
          checked={form.ipv6Slaac}
          onChange={(event) => {
            setForm({ ...form, ipv6Slaac: event.target.checked })
          }}
        />
        {t.connection.ipv6Slaac}
      </label>
    </>
  )
}

function WiredEditor({
  ethernet,
  status,
  onCancel,
  onSaved,
}: {
  ethernet: Ethernet
  status: LinkStatus
  onCancel: () => void
  /** The trial notice above takes the focus. */
  onSaved: () => void
}) {
  const { t } = useI18n()
  const change = useUpdateEthernet()
  // A fixed address that keeps the current one is the usual first step.
  const [form, setForm] = useState<AddressForm>({
    mode: ethernet.mode,
    address: ethernet.address ?? status.addresses[0] ?? '',
    gateway: ethernet.gateway ?? status.gateway ?? '',
    ipv6Slaac: ethernet.ipv6Slaac,
  })
  const [checked, setChecked] = useState(false)
  const local = addressProblems(form, t)
  const server = fieldErrors(change.error)
  const shown = (field: 'address' | 'gateway') =>
    (checked ? local[field] : undefined) ?? server[field]

  return (
    <EditPanel
      title={t.connection.changeWired}
      error={change.error}
      pending={change.isPending}
      submitLabel={t.connection.tryThem}
      onCancel={onCancel}
      onSubmit={() => {
        setChecked(true)
        if (local.address ?? local.gateway) return
        change.mutate(addressBody(form), { onSuccess: onSaved })
      }}
    >
      <AddressFields
        form={form}
        setForm={setForm}
        errors={{ address: shown('address'), gateway: shown('gateway') }}
        current={status}
      />
      <p className={cx(styles.small, styles.muted, formStyles.wide)}>{t.connection.trialNote}</p>
    </EditPanel>
  )
}

function WifiEditor({
  wifi,
  onCancel,
  onSaved,
}: {
  wifi: Wifi
  onCancel: () => void
  onSaved: () => void
}) {
  const { t, locale } = useI18n()
  const change = useUpdateWifi()
  const [form, setForm] = useState({
    enabled: wifi.enabled || wifi.ssid === null,
    ssid: wifi.ssid ?? '',
    hidden: wifi.hidden,
    security: wifi.security,
    passphrase: '',
    country: wifi.country ?? (locale === 'fi' ? 'FI' : ''),
  })
  const [address, setAddress] = useState<AddressForm>({
    mode: wifi.mode,
    address: wifi.address ?? wifi.status?.addresses[0] ?? '',
    gateway: wifi.gateway ?? wifi.status?.gateway ?? '',
    ipv6Slaac: wifi.ipv6Slaac,
  })
  const [checked, setChecked] = useState(false)
  // The saved passphrase stays only for the network it was given for.
  const samePlace = wifi.ssid !== null && form.ssid.trim() === wifi.ssid
  const needsPassphrase = form.security !== 'open'
  const country = form.country.trim().toUpperCase()
  const local: Record<
    'ssid' | 'country' | 'passphrase' | 'address' | 'gateway',
    string | undefined
  > = form.enabled
    ? {
        ssid: form.ssid.trim() && form.ssid.length <= 32 ? undefined : t.connection.needSsid,
        country: /^[A-Z]{2}$/.test(country) ? undefined : t.connection.needCountry,
        passphrase: !needsPassphrase
          ? undefined
          : form.passphrase === ''
            ? samePlace
              ? undefined
              : t.connection.needPassphrase
            : form.passphrase.length < 8 || form.passphrase.length > 63
              ? t.connection.badPassphrase
              : undefined,
        ...addressProblems(address, t),
      }
    : {
        ssid: undefined,
        country: undefined,
        passphrase: undefined,
        address: undefined,
        gateway: undefined,
      }
  const server = fieldErrors(change.error)
  const shown = (field: keyof typeof local) => (checked ? local[field] : undefined) ?? server[field]

  return (
    <EditPanel
      title={t.connection.changeWifi}
      error={change.error}
      pending={change.isPending}
      submitLabel={t.connection.tryThem}
      onCancel={onCancel}
      onSubmit={() => {
        setChecked(true)
        if (Object.values(local).some(Boolean)) return
        change.mutate(
          {
            enabled: form.enabled,
            security: form.security,
            ...(form.enabled
              ? {
                  ssid: form.ssid.trim(),
                  hidden: form.hidden,
                  country,
                  ...(needsPassphrase && form.passphrase ? { passphrase: form.passphrase } : {}),
                  ...addressBody(address),
                }
              : { mode: wifi.mode, ipv6Slaac: wifi.ipv6Slaac }),
          },
          { onSuccess: onSaved },
        )
      }}
    >
      <label className={cx(formStyles.check, formStyles.wide)}>
        <input
          type="checkbox"
          checked={form.enabled}
          onChange={(event) => {
            setForm({ ...form, enabled: event.target.checked })
          }}
        />
        {t.connection.useWifi}
      </label>
      {form.enabled ? (
        <>
          <FormField label={t.connection.ssid} error={shown('ssid')}>
            {(props) => (
              <input
                {...props}
                className={inputClass}
                maxLength={32}
                autoComplete="off"
                spellCheck={false}
                value={form.ssid}
                onChange={(event) => {
                  setForm({ ...form, ssid: event.target.value })
                }}
              />
            )}
          </FormField>
          <FormField label={t.connection.security}>
            {(props) => (
              <select
                {...props}
                className={inputClass}
                value={form.security}
                onChange={(event) => {
                  setForm({ ...form, security: event.target.value as WifiSecurity })
                }}
              >
                {SECURITIES.map((s) => (
                  <option key={s} value={s}>
                    {t.connection.securities[s]}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          {needsPassphrase ? (
            <FormField
              label={t.connection.passphrase}
              hint={samePlace ? t.connection.passphraseKeep : t.connection.passphraseHint}
              error={shown('passphrase')}
            >
              {(props) => (
                <input
                  {...props}
                  type="password"
                  className={inputClass}
                  autoComplete="new-password"
                  value={form.passphrase}
                  onChange={(event) => {
                    setForm({ ...form, passphrase: event.target.value })
                  }}
                />
              )}
            </FormField>
          ) : null}
          <FormField
            label={t.connection.country}
            hint={t.connection.countryHint}
            error={shown('country')}
          >
            {(props) => (
              <input
                {...props}
                className={cx(inputClass, styles.countryInput)}
                maxLength={2}
                autoComplete="country"
                spellCheck={false}
                value={form.country}
                onChange={(event) => {
                  setForm({ ...form, country: event.target.value.toUpperCase() })
                }}
              />
            )}
          </FormField>
          <label className={cx(formStyles.check, formStyles.wide)}>
            <input
              type="checkbox"
              checked={form.hidden}
              onChange={(event) => {
                setForm({ ...form, hidden: event.target.checked })
              }}
            />
            {t.connection.hidden}
          </label>
          <AddressFields
            form={address}
            setForm={setAddress}
            errors={{ address: shown('address'), gateway: shown('gateway') }}
            current={wifi.status}
          />
        </>
      ) : null}
      <p className={cx(styles.small, styles.muted, formStyles.wide)}>{t.connection.trialNote}</p>
    </EditPanel>
  )
}
