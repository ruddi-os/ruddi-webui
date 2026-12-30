// SPDX-License-Identifier: AGPL-3.0-or-later
// The Updates page: automatic or manual, looking for a new version, installing it.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { keys } from '../api/queries.ts'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const START = Date.parse('2026-12-20T18:00:00Z')

/** The app with a clock that the test moves on. */
function renderUpdates(mock: Parameters<typeof renderApp>[1] = {}) {
  let at = START
  const app = renderApp('/updates', {
    ...mock,
    mock: { signedIn: true, now: () => at, ...mock.mock },
  })
  return {
    ...app,
    later: async (ms: number) => {
      at += ms
      await app.queryClient.invalidateQueries({ queryKey: keys.updates })
    },
  }
}

describe('updates', () => {
  it('are automatic by default and can be made manual', async () => {
    const user = userEvent.setup()
    const { container, requests } = renderUpdates()
    const automatic = await screen.findByRole('radio', { name: 'Automatic' })
    const manual = screen.getByRole('radio', { name: 'Manual' })
    expect(automatic).toBeChecked()
    expect(screen.getByText(/It installs by itself tonight/)).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).queryByText('New version')).toBeNull()
    await expectNoAxeViolations(container)

    await user.click(manual)
    await waitFor(() => {
      expect(manual).toBeEnabled()
    })
    expect(manual).toBeChecked()
    expect(automatic).not.toBeChecked()
    expect(screen.getByText(/It installs only when you start it here/)).toBeInTheDocument()
    const change = requests.find((r) => r.method === 'PATCH')
    expect(await change?.json()).toEqual({ mode: 'check' })
    // Now the owner has to know about it, so the menu says so on every page.
    expect(within(nav).getByText('New version')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(automatic)
    await waitFor(() => {
      expect(automatic).toBeEnabled()
    })
    expect(automatic).toBeChecked()
    expect(within(nav).queryByText('New version')).toBeNull()
  })

  it('says when looking for updates is off', async () => {
    const user = userEvent.setup()
    renderUpdates({ mock: { updateMode: 'off' } })
    expect(await screen.findByText(/Looking for updates is turned off/)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Automatic' })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: 'Manual' })).not.toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Automatic' }))
    await waitFor(() => {
      expect(screen.queryByText(/Looking for updates is turned off/)).toBeNull()
    })
  })

  it('installs only after asking, and shows how far it is', async () => {
    const user = userEvent.setup()
    const { container, requests, later } = renderUpdates()
    await user.click(await screen.findByRole('button', { name: 'Install' }))
    const question = screen.getByRole('group', { name: /Install version 2026\.12\.2 now\?/ })
    expect(requests.some((r) => r.method === 'POST')).toBe(false)

    await user.click(within(question).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('button', { name: 'Yes, install' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Install' }))
    expect(screen.getByRole('button', { name: 'Yes, install' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Yes, install' }))
    expect(await screen.findByText('Installing the new version')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull()

    await later(3000)
    expect(
      await screen.findByRole('progressbar', { name: 'Progress of the installation' }),
    ).toHaveValue(50)
    await expectNoAxeViolations(container)

    await later(4000)
    expect(await screen.findByText('Restarting into the new version')).toBeInTheDocument()
    await later(3000)
    expect(await screen.findByText('Checking that the new version works')).toBeInTheDocument()
    await later(3000)
    expect(await screen.findByText('Up to date')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull()
  })

  it('stays on the page while the device restarts', async () => {
    const user = userEvent.setup()
    const { api, later } = renderUpdates()
    await user.click(await screen.findByRole('button', { name: 'Install' }))
    await user.click(screen.getByRole('button', { name: 'Yes, install' }))
    await screen.findByText('Installing the new version')

    const handle = api.handle
    api.handle = () => Promise.reject(new TypeError('Failed to fetch'))
    void later(7000)
    expect(
      await screen.findByText(/No connection to the device right now/, {}, { timeout: 8000 }),
    ).toBeInTheDocument()

    api.handle = handle
    await later(6000)
    expect(await screen.findByText('Up to date')).toBeInTheDocument()
  }, 15_000)

  it('looks for a new version', async () => {
    const user = userEvent.setup()
    const { later } = renderUpdates()
    await user.click(await screen.findByRole('button', { name: 'Check now' }))
    expect(await screen.findByText('Looking for a new version')).toBeInTheDocument()
    await later(2000)
    expect(await screen.findByRole('button', { name: 'Check now' })).toBeEnabled()
  })

  it('shows the state but no controls to the read-only role', async () => {
    renderUpdates({ mock: { signedInAs: 'viewer' } })
    expect(await screen.findByText('Version 2026.12.2 is available')).toBeInTheDocument()
    expect(screen.getByText(/Your role can view this page/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull()
    expect(screen.getByRole('radio', { name: 'Automatic' })).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'Manual' })).toBeDisabled()
  })

  it('speaks Finnish', async () => {
    const { container } = renderUpdates({ locale: 'fi', mock: { updateMode: 'check' } })
    expect(await screen.findByRole('radio', { name: 'Käsin' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Asenna' })).toBeInTheDocument()
    expect(container).not.toHaveTextContent('undefined')
  })

  it('lists a new version in the diagnostics when updates are manual', async () => {
    renderApp('/diagnostics', { mock: { signedIn: true, updateMode: 'check' } })
    expect(
      await screen.findByRole('heading', { name: 'A new version is available' }),
    ).toBeInTheDocument()
  })
})
