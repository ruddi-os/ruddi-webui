// SPDX-License-Identifier: AGPL-3.0-or-later
// The System page: the device's settings, restart and shut down, SSH with keys,
// and the factory reset. The steps that give full control ask for the password.
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const KEY =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGq3mVvJ0xWkB1pN4yF7sQe2nTzR8cLhD5uXbKoPwA9M anna@laptop'

type Mock = NonNullable<Parameters<typeof renderApp>[1]>['mock']
const renderSystem = (path = '/system', mock: Mock = {}) =>
  renderApp(path, {
    mock: { signedIn: true, now: () => Date.parse('2026-12-28T12:00:00Z'), ...mock },
  })

const card = (name: string) => screen.getByRole('region', { name })
const lastBody = async (requests: Request[], method: string, path: string) =>
  (await requests
    .filter((r) => r.method === method && r.url.endsWith(path))
    .at(-1)
    ?.json()) as unknown

describe('System', () => {
  it('changes the device’s name, light, button and profile', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderSystem()
    const settings = await screen.findByRole('region', { name: 'Settings' })
    expect(within(settings).getByText('Pin 17')).toBeInTheDocument()
    expect(within(settings).getByText('Automatic, now Standard')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(within(settings).getByRole('button', { name: 'Change the device settings' }))
    const form = screen.getByRole('form', { name: 'Change the device settings' })
    const name = within(form).getByLabelText('Name in the network')
    await user.clear(name)
    await user.type(name, '-dns')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(
      within(form).getByText('Use letters a to z, digits and hyphens, not at the start or end.'),
    ).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.clear(name)
    await user.type(name, 'Kitchen-DNS')
    await user.click(within(form).getByRole('checkbox', { name: /The light on the board/ }))
    await user.click(within(form).getByRole('checkbox', { name: /A button for the factory reset/ }))
    await user.click(within(form).getByRole('radio', { name: 'Light' }))
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    const after = await screen.findByRole('region', { name: 'Settings' })
    expect(within(after).getByText('kitchen-dns')).toBeInTheDocument()
    expect(within(after).getByText('Dark')).toBeInTheDocument()
    expect(within(after).getByText('None')).toBeInTheDocument()
    expect(await lastBody(requests, 'PATCH', '/system/settings')).toEqual({
      hostname: 'kitchen-dns',
      statusLed: false,
      resetButtonGpio: null,
      profile: 'lite',
    })
    // The device's facts follow.
    expect(await within(card('This device')).findByText('kitchen-dns')).toBeInTheDocument()
  })

  it('restarts after asking once more', async () => {
    const user = userEvent.setup()
    const { requests } = renderSystem()
    const power = await screen.findByRole('region', { name: 'Restart and shut down' })
    await user.click(within(power).getByRole('button', { name: 'Restart' }))
    expect(requests.some((r) => r.url.endsWith('/system/restart'))).toBe(false)
    await user.click(within(power).getByRole('button', { name: 'Yes, restart' }))
    expect(await within(power).findByRole('status')).toHaveTextContent(
      'RuDDI is restarting. It is back in a minute or two, and then you sign in again.',
    )
  })

  it('shuts down after asking once more', async () => {
    const user = userEvent.setup()
    renderSystem()
    const power = await screen.findByRole('region', { name: 'Restart and shut down' })
    await user.click(within(power).getByRole('button', { name: 'Shut down' }))
    await user.click(within(power).getByRole('button', { name: 'Yes, shut down' }))
    expect(await within(power).findByRole('status')).toHaveTextContent(
      'To start it again, turn its power off and on.',
    )
  })

  it('opens SSH with a key and the password', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderSystem('/system?tab=ssh')
    const state = await screen.findByRole('region', { name: 'SSH' })
    expect(within(state).getByText('Off')).toBeInTheDocument()
    // Without a key only the user name and password are left.
    let form = within(state).getByRole('form', { name: 'Turn on SSH' })
    const allow = within(form).getByRole('checkbox', { name: 'Allow user name and password' })
    expect(allow).toBeChecked()
    await user.click(allow)
    expect(within(form).getByText('Allow this, or add a key below first.')).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Turn on SSH' })).toBeDisabled()
    expect(within(card('Keys')).getByText('No keys yet.')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(screen.getByRole('button', { name: 'Add a key' }))
    form = screen.getByRole('form', { name: 'Add a key' })
    await user.click(within(form).getByRole('button', { name: 'Add' }))
    expect(within(form).getByText('Paste one line of a .pub file.')).toBeInTheDocument()
    expect(within(form).getByText('Give your password.')).toBeInTheDocument()

    await user.type(
      within(form).getByLabelText('Public key'),
      '-----BEGIN OPENSSH PRIVATE KEY-----',
    )
    await user.type(within(form).getByLabelText('Your password'), 'secret-pass')
    await user.click(within(form).getByRole('button', { name: 'Add' }))
    expect(
      await within(form).findByText(
        'That is a private key. Give the public one, from the .pub file.',
      ),
    ).toBeInTheDocument()

    await user.clear(within(form).getByLabelText('Public key'))
    await user.click(within(form).getByLabelText('Public key'))
    await user.paste(KEY)
    await user.clear(within(form).getByLabelText('Your password'))
    await user.type(within(form).getByLabelText('Your password'), 'wrong')
    await user.click(within(form).getByRole('button', { name: 'Add' }))
    expect(await within(form).findByText('Your password is wrong.')).toBeInTheDocument()

    await user.clear(within(form).getByLabelText('Your password'))
    await user.type(within(form).getByLabelText('Your password'), 'secret-pass')
    await user.click(within(form).getByRole('button', { name: 'Add' }))
    expect(await within(card('Keys')).findByText('anna@laptop')).toBeInTheDocument()
    expect(await lastBody(requests, 'POST', '/ssh/keys')).toEqual({
      key: KEY,
      password: 'secret-pass',
    })

    form = within(card('SSH')).getByRole('form', { name: 'Turn on SSH' })
    await user.click(within(form).getByRole('button', { name: 'Turn on SSH' }))
    expect(within(form).getByText('Give your password.')).toBeInTheDocument()
    await user.type(within(form).getByLabelText('Your password'), 'secret-pass')
    await user.click(within(form).getByRole('button', { name: 'Turn on SSH' }))
    expect(await within(card('SSH')).findByText('On')).toBeInTheDocument()
    expect(await lastBody(requests, 'PATCH', '/ssh')).toEqual({
      enabled: true,
      passwordLogin: false,
      password: 'secret-pass',
    })
    expect(within(card('SSH')).getByText('a key (as root)')).toBeInTheDocument()
    expect(within(card('SSH')).getByText('ssh root@localhost')).toBeInTheDocument()
    expect(
      within(card('Keys')).getByText('Removing the last key turns SSH off.'),
    ).toBeInTheDocument()

    // The last key gone, SSH is off.
    await user.click(within(card('Keys')).getByRole('button', { name: 'Remove anna@laptop' }))
    await user.click(within(card('Keys')).getByRole('button', { name: 'Yes, remove' }))
    expect(await within(card('SSH')).findByText('Off')).toBeInTheDocument()
    expect(within(card('Keys')).getByText('No keys yet.')).toBeInTheDocument()
  })

  it('opens SSH with the user name and password, without a key', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderSystem('/system?tab=ssh')
    let form = await screen.findByRole('form', { name: 'Turn on SSH' })
    await user.type(within(form).getByLabelText('Your password'), 'wrong')
    await user.click(within(form).getByRole('button', { name: 'Turn on SSH' }))
    expect(await within(form).findByText('Your password is wrong.')).toBeInTheDocument()
    await user.clear(within(form).getByLabelText('Your password'))
    await user.type(within(form).getByLabelText('Your password'), 'secret-pass')
    await user.click(within(form).getByRole('button', { name: 'Turn on SSH' }))
    expect(await within(card('SSH')).findByText('On')).toBeInTheDocument()
    expect(await lastBody(requests, 'PATCH', '/ssh')).toEqual({
      enabled: true,
      passwordLogin: true,
      password: 'secret-pass',
    })
    expect(within(card('SSH')).getByText('user name and password')).toBeInTheDocument()
    expect(within(card('SSH')).getByText(/^ssh \w+@localhost$/)).toBeInTheDocument()
    // Keys only would leave no way in.
    expect(screen.queryByRole('button', { name: 'Allow keys only' })).not.toBeInTheDocument()
    await expectNoAxeViolations(container)

    // With a key, passwords can go and come back while SSH stays on.
    await user.click(screen.getByRole('button', { name: 'Add a key' }))
    form = screen.getByRole('form', { name: 'Add a key' })
    await user.click(within(form).getByLabelText('Public key'))
    await user.paste(KEY)
    await user.type(within(form).getByLabelText('Your password'), 'secret-pass')
    await user.click(within(form).getByRole('button', { name: 'Add' }))
    expect(
      await within(card('SSH')).findByText('a key (as root), or user name and password'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Removing the last key turns SSH off.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Allow keys only' }))
    await user.click(screen.getByRole('button', { name: 'Yes, keys only' }))
    expect(await within(card('SSH')).findByText('a key (as root)')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Allow passwords' }))
    form = screen.getByRole('form', { name: 'Allow passwords' })
    expect(within(form).queryByRole('checkbox')).not.toBeInTheDocument()
    await user.type(within(form).getByLabelText('Your password'), 'secret-pass')
    await user.click(within(form).getByRole('button', { name: 'Allow passwords' }))
    expect(await screen.findByRole('button', { name: 'Allow keys only' })).toBeInTheDocument()

    // Off turns the passwords off as well.
    await user.click(screen.getByRole('button', { name: 'Turn off SSH' }))
    await user.click(screen.getByRole('button', { name: 'Yes, turn off' }))
    form = await screen.findByRole('form', { name: 'Turn on SSH' })
    expect(within(form).getByRole('checkbox')).not.toBeChecked()
  })

  it('waits after five wrong passwords', async () => {
    const user = userEvent.setup()
    renderSystem('/system?tab=reset')
    const reset = await screen.findByRole('region', { name: 'Factory reset' })
    const password = within(reset).getByLabelText('Your password')
    await user.type(password, 'wrong')
    for (let i = 0; i < 5; i += 1) {
      if (i === 0) await user.click(within(reset).getByRole('button', { name: 'Erase everything' }))
      await user.click(within(reset).getByRole('button', { name: 'Yes, erase' }))
      await within(reset).findByText('Your password is wrong.')
    }
    await user.clear(password)
    await user.type(password, 'secret-pass')
    await user.click(within(reset).getByRole('button', { name: 'Yes, erase' }))
    expect(await within(reset).findByRole('alert')).toHaveTextContent(
      'Too many tries. Try again in 60 seconds.',
    )
  })

  it('erases everything and keeps the network', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderSystem('/system?tab=reset')
    const reset = await screen.findByRole('region', { name: 'Factory reset' })
    expect(within(reset).getByRole('link', { name: 'Make a backup first' })).toHaveAttribute(
      'href',
      '/system?tab=backup',
    )
    expect(within(reset).getByRole('checkbox', { name: 'Keep the network settings' })).toBeChecked()
    await expectNoAxeViolations(container)

    await user.click(within(reset).getByRole('button', { name: 'Erase everything' }))
    await user.click(within(reset).getByRole('button', { name: 'Yes, erase' }))
    expect(within(reset).getByText('Give your password.')).toBeInTheDocument()
    expect(requests.some((r) => r.url.endsWith('/factory-reset'))).toBe(false)

    await user.type(within(reset).getByLabelText('Your password'), 'secret-pass')
    await user.click(within(reset).getByRole('button', { name: 'Yes, erase' }))
    expect(await within(reset).findByRole('status')).toHaveTextContent(
      'Then open it at the same address and set it up as new',
    )
    expect(await lastBody(requests, 'POST', '/system/factory-reset')).toEqual({
      password: 'secret-pass',
      keepNetwork: true,
    })
  })

  it('shows a read-only role the device and SSH, without controls', async () => {
    renderSystem('/system', { signedIn: false, signedInAs: 'viewer' })
    await screen.findByRole('region', { name: 'Settings' })
    const tabs = screen.getByRole('navigation', { name: 'Parts of the system settings' })
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Device', 'SSH'])
    expect(screen.queryByRole('button', { name: /Change/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Restart and shut down' })).not.toBeInTheDocument()
  })
})
