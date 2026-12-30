// SPDX-License-Identifier: AGPL-3.0-or-later
// Backup and restore: the settings file downloads, and a restore first says
// what each part would change, then restores the parts the owner picks.
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const OLD = `# RuDDI settings from cabin-pi
[backup]
saved_at = "2026-11-02T08:30:00Z"
hostname = "cabin-pi"
version = "0.0.11"

[system]
hostname = "cabin-pi"
status_led = true
reset_button_gpio = 17

[time]
time_zone = "Europe/Helsinki"

[dns]
block_ttl = 10
upstreams = ["tls://1.1.1.1#cloudflare-dns.com"]

[dhcp]
enabled = true

[network]
wifi_ssid = "Cabin"

[updates]
mode = "install"

[lights]
colour = "green"
`

const renderBackup = () =>
  renderApp('/system?tab=backup', {
    mock: { signedIn: true, now: () => Date.parse('2026-12-28T12:00:00Z') },
  })
const card = (name: string) => screen.getByRole('region', { name })
const lastBody = async (requests: Request[], path: string) =>
  (await requests
    .filter((r) => r.method === 'POST' && r.url.endsWith(path))
    .at(-1)
    ?.json()) as unknown

describe('Backup and restore', () => {
  const blobs: Blob[] = []
  beforeEach(() => {
    blobs.length = 0
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob)
      return 'blob:backup'
    })
    URL.revokeObjectURL = vi.fn()
    // jsdom can't follow the link; the file is in the blob already.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('downloads the settings file', async () => {
    const user = userEvent.setup()
    const { container } = renderBackup()
    const save = await screen.findByRole('region', { name: 'Back up the settings' })
    expect(within(save).getByText(/Not in it: user accounts, passwords/)).toBeInTheDocument()
    await expectNoAxeViolations(container)
    await user.click(within(save).getByRole('button', { name: 'Download the backup' }))
    expect(await within(save).findByRole('status')).toHaveTextContent(
      'Saved as ruddi-settings-ruddi-2026-12-28.toml.',
    )
    const text = await blobs[0]?.text()
    expect(text).toContain('[system]\nhostname = "ruddi"')
    expect(text).toContain('hostname = "ruddi"')
  })

  it('says what a file would change and restores the picked parts', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderBackup()
    const restore = await screen.findByRole('region', { name: 'Restore from a backup' })
    await user.upload(
      within(restore).getByLabelText('Backup file'),
      new File([OLD], 'cabin.toml', { type: 'application/toml' }),
    )
    const form = await within(restore).findByRole('form', { name: 'Restore from a backup' })
    expect(within(form).getByText('cabin-pi')).toBeInTheDocument()
    expect(within(form).getByText('0.0.11')).toBeInTheDocument()
    expect(
      within(form).getByText(
        'This release doesn’t know these parts of the file, so they stay out: lights.',
      ),
    ).toBeInTheDocument()
    expect(within(form).getByText('dns.block_ttl: 2 → 10')).toBeInTheDocument()
    expect(within(form).getByText('dns.upstreams: 1 new, 2 gone')).toBeInTheDocument()
    expect(within(form).getByText('system.hostname: ruddi → cabin-pi')).toBeInTheDocument()
    expect(within(form).getByText('network.wifi_ssid: empty → Cabin')).toBeInTheDocument()

    // Every part that changes is picked, but the network only when asked.
    const part = (name: RegExp) => within(form).getByRole('checkbox', { name })
    expect(part(/^DNS/)).toBeChecked()
    expect(part(/^DHCP/)).toBeChecked()
    expect(part(/^System/)).toBeChecked()
    expect(part(/^Network/)).not.toBeChecked()
    expect(part(/^Updates/)).toBeDisabled()
    expect(within(form).queryByLabelText('Wi-Fi password')).not.toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(part(/^Network/))
    expect(within(form).getByLabelText('Wi-Fi password')).toBeInTheDocument()
    await user.click(part(/^Network/))

    await user.click(within(form).getByRole('button', { name: 'Restore' }))
    await user.click(within(form).getByRole('button', { name: 'Yes, restore' }))
    expect(within(form).getByText('Give your password.')).toBeInTheDocument()
    expect(requests.some((r) => r.url.endsWith('/backup/restore'))).toBe(false)

    await user.type(within(form).getByLabelText('Your password'), 'wrong')
    await user.click(within(form).getByRole('button', { name: 'Yes, restore' }))
    expect(await within(form).findByText('Your password is wrong.')).toBeInTheDocument()

    await user.clear(within(form).getByLabelText('Your password'))
    await user.type(within(form).getByLabelText('Your password'), 'secret-pass')
    await user.click(within(form).getByRole('button', { name: 'Yes, restore' }))
    const done = await within(restore).findByRole('status')
    expect(done).toHaveTextContent('The settings are restored.')
    expect(done).toHaveTextContent('The DHCP server was on in the backup.')
    expect(within(done).getByRole('link', { name: 'on the DHCP page' })).toHaveAttribute(
      'href',
      '/dhcp',
    )
    expect(await lastBody(requests, '/backup/restore')).toEqual({
      file: OLD,
      parts: ['dns', 'dhcp', 'system'],
      password: 'secret-pass',
    })

    // The restored name shows on the device's settings.
    await user.click(screen.getByRole('link', { name: 'Device' }))
    expect(
      await within(await screen.findByRole('region', { name: 'Settings' })).findByText('cabin-pi'),
    ).toBeInTheDocument()
  })

  it('lists what is wrong with a file', async () => {
    const user = userEvent.setup()
    renderBackup()
    const restore = await screen.findByRole('region', { name: 'Restore from a backup' })
    await user.upload(
      within(restore).getByLabelText('Backup file'),
      new File(['[dns]\nblock_ttl = 999999\nnot a setting\n'], 'bad.toml'),
    )
    const alert = await within(restore).findByRole('alert')
    expect(alert).toHaveTextContent('This file can’t be restored:')
    expect(
      within(alert).getByText('dns.block_ttl: Must be a whole number from 0 to 86400.'),
    ).toBeInTheDocument()
    expect(
      within(alert).getByText('Line 3: expected a [table] or key = value.'),
    ).toBeInTheDocument()
    expect(card('Restore from a backup')).not.toContainElement(
      screen.queryByRole('form', { name: 'Restore from a backup' }),
    )
  })
})
