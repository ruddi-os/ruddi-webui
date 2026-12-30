// SPDX-License-Identifier: AGPL-3.0-or-later
// The Connection page: a fixed address, Wi-Fi, and the trial that the device undoes
// unless the new settings are kept over a connection that uses them.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { setTransport } from '../api/client.ts'
import { keys } from '../api/queries.ts'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const START = Date.parse('2026-12-28T12:00:00Z')

/** The app with a device clock that the test moves on. */
function renderNetwork(mock: NonNullable<Parameters<typeof renderApp>[1]>['mock'] = {}) {
  let at = START
  const app = renderApp('/network', { mock: { signedIn: true, now: () => at, ...mock } })
  return {
    ...app,
    later: async (ms: number) => {
      at += ms
      await app.queryClient.invalidateQueries({ queryKey: keys.network })
    },
  }
}

async function openWiredEditor(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Change the wired port' }))
  return screen.getByRole('form', { name: 'Change the wired port' })
}

describe('connection', () => {
  it('shows what each interface has and keeps the current address as a fixed one', async () => {
    const user = userEvent.setup()
    const { container, requests, later } = renderNetwork()
    expect(await screen.findByRole('heading', { name: 'Wired port' })).toBeInTheDocument()
    expect(screen.getByText('192.168.1.2/24')).toBeInTheDocument()
    expect(screen.getByText('From the router')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    const form = await openWiredEditor(user)
    await user.click(within(form).getByRole('radio', { name: 'Fixed address' }))
    // The current address and router are filled in, so one click keeps them.
    expect(within(form).getByLabelText('Address with prefix')).toHaveValue('192.168.1.2/24')
    expect(within(form).getByLabelText('Router')).toHaveValue('192.168.1.1')
    await expectNoAxeViolations(container)
    await user.click(within(form).getByRole('button', { name: 'Try these settings' }))

    const trial = await screen.findByRole('region', { name: 'New network settings on trial' })
    // The notice takes over from the closed form.
    await waitFor(() => {
      expect(trial).toHaveFocus()
    })
    expect(within(trial).getByText(/come back in 2:00|come back in 1:5\d/)).toBeInTheDocument()
    expect(within(trial).getByText(/Checking that RuDDI can still be reached/)).toBeInTheDocument()
    const change = requests.find((r) => r.method === 'PATCH')
    expect(await change?.json()).toEqual({
      mode: 'static',
      address: '192.168.1.2/24',
      gateway: '192.168.1.1',
      ipv6Slaac: true,
    })
    // While the trial runs, nothing else can be changed.
    expect(screen.queryByRole('button', { name: 'Change the wired port' })).toBeNull()

    // The device uses the new settings and this page still reaches it, so they stay.
    await later(3000)
    expect(
      await screen.findByText('The new network settings are kept.', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(requests.some((r) => r.method === 'POST' && r.url.endsWith('/network/confirm'))).toBe(
      true,
    )
    expect(await screen.findByText('Fixed, 192.168.1.2/24 → 192.168.1.1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change the wired port' })).toBeEnabled()
  })

  it('points to a new address and tells when the old settings came back', async () => {
    const user = userEvent.setup()
    const { later } = renderNetwork()
    const form = await openWiredEditor(user)
    await user.click(within(form).getByRole('radio', { name: 'Fixed address' }))
    const address = within(form).getByLabelText('Address with prefix')
    await user.clear(address)
    await user.type(address, '192.168.1.50/24')
    await later(0)
    await user.click(within(form).getByRole('button', { name: 'Try these settings' }))
    await screen.findByRole('region', { name: 'New network settings on trial' })
    await later(3000)

    // This page uses the old address, so it can't keep them: it links to the new one.
    const link = await screen.findByRole('link', { name: /192\.168\.1\.50/ }, { timeout: 4000 })
    expect(link.getAttribute('href')).toMatch(/^http:\/\/192\.168\.1\.50(:\d+)?\/$/)
    expect(screen.queryByRole('button', { name: 'Keep these settings' })).toBeNull()

    // Nobody kept them in time.
    await later(120_000)
    expect(
      await screen.findByText(/so the ones from before are back/, {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(screen.getByText('From the router')).toBeInTheDocument()
  })

  it('says at once where to look when the router gives the new address', async () => {
    const user = userEvent.setup()
    const { later } = renderNetwork()
    let form = await openWiredEditor(user)
    await user.click(within(form).getByRole('radio', { name: 'Fixed address' }))
    await user.click(within(form).getByRole('button', { name: 'Try these settings' }))
    await later(3000)
    await screen.findByText('The new network settings are kept.', {}, { timeout: 4000 })

    form = await openWiredEditor(user)
    await user.click(within(form).getByRole('radio', { name: 'From the router' }))
    await user.click(within(form).getByRole('button', { name: 'Try these settings' }))
    const trial = await screen.findByRole('region', { name: 'New network settings on trial' })
    expect(within(trial).getByText(/will probably change/)).toBeInTheDocument()
    expect(within(trial).getByText(/router’s list of devices/)).toBeInTheDocument()
  })

  it('says the change was probably kept when RuDDI stops answering here', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) })
      renderNetwork()
      const form = await openWiredEditor(user)
      await user.click(within(form).getByRole('radio', { name: 'Fixed address' }))
      const address = within(form).getByLabelText('Address with prefix')
      await user.clear(address)
      await user.type(address, '192.168.1.50/24')
      await user.click(within(form).getByRole('button', { name: 'Try these settings' }))
      const trial = await screen.findByRole('region', { name: 'New network settings on trial' })
      // The device moves away and this page's requests go unanswered.
      setTransport(() => Promise.reject(new TypeError('Failed to fetch')))
      await vi.advanceTimersByTimeAsync(121_000)
      expect(within(trial).getByText(/time is up/i)).toBeInTheDocument()
      await vi.advanceTimersByTimeAsync(11_000)
      expect(within(trial).getByText(/were probably kept/)).toBeInTheDocument()
      // It was kept elsewhere: nothing is left to keep.
      expect(within(trial).getByText('Open RuDDI at its new address:')).toBeInTheDocument()
      expect(within(trial).getByRole('link', { name: /192\.168\.1\.50/ })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('checks a fixed address before sending it', async () => {
    const user = userEvent.setup()
    const { requests } = renderNetwork()
    const form = await openWiredEditor(user)
    await user.click(within(form).getByRole('radio', { name: 'Fixed address' }))
    const address = within(form).getByLabelText('Address with prefix')
    const router = within(form).getByLabelText('Router')
    await user.clear(address)
    await user.type(address, '192.168.1.300/24')
    await user.click(within(form).getByRole('button', { name: 'Try these settings' }))
    expect(address).toHaveAccessibleDescription(/Give the address with its prefix/)

    await user.clear(address)
    await user.type(address, '192.168.1.50/24')
    await user.clear(router)
    await user.type(router, '10.0.0.1')
    expect(router).toHaveAccessibleDescription(/must be in the same network/)
    expect(requests.some((r) => r.method === 'PATCH')).toBe(false)
  })

  it('needs the passphrase and country for a new Wi-Fi network', async () => {
    const user = userEvent.setup()
    const { requests } = renderNetwork()
    await user.click(await screen.findByRole('button', { name: 'Change Wi-Fi' }))
    const form = screen.getByRole('form', { name: 'Change Wi-Fi' })
    expect(within(form).getByRole('checkbox', { name: 'Use Wi-Fi' })).toBeChecked()
    await user.type(within(form).getByLabelText('Network name'), 'Koti')
    await user.click(within(form).getByRole('button', { name: 'Try these settings' }))
    expect(within(form).getByLabelText('Passphrase')).toHaveAccessibleDescription(
      /Give the passphrase/,
    )
    expect(within(form).getByLabelText('Country')).toHaveAccessibleDescription(/two letters/)
    expect(requests.some((r) => r.method === 'PATCH')).toBe(false)

    await user.type(within(form).getByLabelText('Passphrase'), 'correct horse')
    await user.type(within(form).getByLabelText('Country'), 'fi')
    await user.click(within(form).getByRole('button', { name: 'Try these settings' }))
    await screen.findByRole('region', { name: 'New network settings on trial' })
    const change = requests.find((r) => r.method === 'PATCH')
    expect(change?.url).toMatch(/\/network\/wifi$/)
    expect(await change?.json()).toEqual({
      enabled: true,
      security: 'wpa2-wpa3',
      ssid: 'Koti',
      hidden: false,
      country: 'FI',
      passphrase: 'correct horse',
      mode: 'dhcp',
      ipv6Slaac: true,
    })
  })

  it('offers to keep a change made somewhere else, on every page', async () => {
    const user = userEvent.setup()
    const { api, later } = renderNetwork()
    await screen.findByRole('heading', { name: 'Wired port' })
    // Another browser makes a change that keeps this page's address.
    const session = (await (
      await api.handle(new Request('http://localhost/api/v1/auth/session'))
    )?.json()) as { csrfToken: string }
    await api.handle(
      new Request('http://localhost/api/v1/network/ethernet', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
        body: JSON.stringify({ mode: 'static', address: '192.168.1.2/24', gateway: '192.168.1.1' }),
      }),
    )
    await later(3000)
    const trial = await screen.findByRole('region', { name: 'New network settings on trial' })
    expect(within(trial).queryByText(/Checking that RuDDI/)).toBeNull()
    await user.click(screen.getByRole('link', { name: 'Dashboard' }))
    const keep = await screen.findByRole('button', { name: 'Keep these settings' })
    await user.click(keep)
    expect(await screen.findByText('The new network settings are kept.')).toBeInTheDocument()
  })

  it('shows the settings without controls to the read-only role', async () => {
    renderNetwork({ signedInAs: 'viewer' })
    expect(await screen.findByRole('heading', { name: 'Wired port' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change the wired port' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Change Wi-Fi' })).toBeNull()
  })

  it('has no wired port on a Pi Zero W', async () => {
    renderNetwork({ build: 'rpi1' })
    expect(await screen.findByText('This board has no wired port.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText('192.168.1.37/24')).toBeInTheDocument()
    })
  })
})
