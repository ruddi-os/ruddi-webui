// SPDX-License-Identifier: AGPL-3.0-or-later
// The editing pages: lists, rules, groups, clients, local DNS, users and tools.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const viewer = { mock: { signedInAs: 'viewer' } }

describe('lists', () => {
  it('adds a list, which waits for its first download', async () => {
    const user = userEvent.setup()
    const { container } = renderApp('/lists')
    await screen.findByRole('table', { name: 'List subscriptions' })
    await user.click(screen.getByRole('button', { name: 'Add a list' }))

    expect(screen.getByRole('heading', { name: 'Add a list' })).toHaveFocus()
    await expectNoAxeViolations(container)

    // The address is checked before anything is sent.
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByLabelText('Address of the list')).toHaveAttribute('aria-invalid', 'true')

    await user.type(
      screen.getByLabelText('Address of the list'),
      'https://lists.example.net/trackers.txt',
    )
    await user.type(screen.getByLabelText(/^Name/), 'Trackers')
    await user.click(screen.getByRole('checkbox', { name: 'Kids' }))
    await user.click(screen.getByRole('button', { name: 'Add' }))

    const table = screen.getByRole('table', { name: 'List subscriptions' })
    const row = (await within(table).findByText('Trackers')).closest('tr')
    expect(row).not.toBeNull()
    expect(within(row as HTMLElement).getByText('Waiting')).toBeInTheDocument()
    expect(within(row as HTMLElement).getByText('Default, Kids')).toBeInTheDocument()
    // Focus returns to the button that opened the panel.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add a list' })).toHaveFocus()
    })
  })

  it('switches a list off and removes another after asking', async () => {
    const user = userEvent.setup()
    renderApp('/lists')
    const table = await screen.findByRole('table', { name: 'List subscriptions' })

    const use = within(table).getByRole('switch', { name: 'Use StevenBlack hosts' })
    expect(use).toHaveAttribute('aria-checked', 'true')
    await user.click(use)
    await waitFor(() => {
      expect(use).toHaveAttribute('aria-checked', 'false')
    })

    await user.click(within(table).getByRole('button', { name: 'Remove Gambling' }))
    const yes = within(table).getByRole('button', { name: 'Yes, remove' })
    expect(yes).toHaveFocus()
    await user.click(yes)
    await waitFor(() => {
      expect(within(table).queryByText('Gambling')).toBeNull()
    })
  })

  it('shows no editing controls to the read-only role', async () => {
    renderApp('/lists', viewer)
    await screen.findByRole('table', { name: 'List subscriptions' })
    expect(screen.getByText(/Your role can view this page/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add a list' })).toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
  })
})

describe('rules', () => {
  it('adds an allow rule for a domain and everything under it', async () => {
    const user = userEvent.setup()
    const { router, container } = renderApp('/lists')
    await screen.findByRole('table', { name: 'List subscriptions' })
    await user.click(screen.getByRole('link', { name: 'Your rules' }))
    expect(router.state.location.search).toEqual({ tab: 'rules' })

    await screen.findByRole('table', { name: 'Allow and block rules' })
    await user.click(screen.getByRole('button', { name: 'Add a rule' }))
    await user.selectOptions(screen.getByLabelText('Action'), 'allow')
    await user.selectOptions(screen.getByLabelText('Match'), 'subtree')
    await user.type(screen.getByLabelText('Domain'), 'not a domain')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByLabelText('Domain')).toHaveAccessibleDescription(
      expect.stringContaining('Enter a domain name') as string,
    )

    await user.clear(screen.getByLabelText('Domain'))
    await user.type(screen.getByLabelText('Domain'), 'School.Example')
    await user.click(screen.getByRole('button', { name: 'Add' }))

    const table = screen.getByRole('table', { name: 'Allow and block rules' })
    const cell = await within(table).findByText('school.example')
    const row = cell.closest('tr') as HTMLElement
    expect(within(row).getByText('Allow')).toBeInTheDocument()
    expect(within(row).getByText('With subdomains')).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })
})

describe('groups', () => {
  it('adds a group and offers it to lists, but never removes the default group', async () => {
    const user = userEvent.setup()
    renderApp('/lists?tab=groups')
    const table = await screen.findByRole('table', { name: 'Groups' })
    expect(within(table).queryByRole('button', { name: 'Remove Default' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Add a group' }))
    await user.type(screen.getByLabelText('Name'), 'Guests')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await within(table).findByText('Guests')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Lists' }))
    await screen.findByRole('table', { name: 'List subscriptions' })
    await user.click(screen.getByRole('button', { name: 'Add a list' }))
    expect(screen.getByRole('checkbox', { name: 'Guests' })).not.toBeChecked()
  })
})

describe('clients', () => {
  it('names a client and moves it to another group', async () => {
    const user = userEvent.setup()
    const { container } = renderApp('/clients')
    const table = await screen.findByRole('table', { name: 'Clients' })
    await expectNoAxeViolations(container)

    await user.click(within(table).getByRole('button', { name: 'Edit living-room-tv.home.arpa' }))
    await user.type(screen.getByLabelText(/^Name/), 'Living room TV')
    await user.click(screen.getByRole('checkbox', { name: 'Default' }))
    await user.click(screen.getByRole('checkbox', { name: 'Kids' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    const link = await within(table).findByRole('link', { name: 'Living room TV' })
    const row = link.closest('tr') as HTMLElement
    expect(within(row).getByText('Kids')).toBeInTheDocument()
    // The name links to that client's queries.
    expect(link).toHaveAttribute('href', '/queries?client=192.168.1.20')
  })

  it('needs at least one group', async () => {
    const user = userEvent.setup()
    renderApp('/clients')
    const table = await screen.findByRole('table', { name: 'Clients' })
    await user.click(within(table).getByRole('button', { name: 'Edit Anna’s phone' }))
    await user.click(screen.getByRole('checkbox', { name: 'Default' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('group', { name: 'Groups' })).toHaveAccessibleDescription(
      'Choose at least one group.',
    )
  })
})

describe('local DNS', () => {
  it('adds a record and a forwarded zone', async () => {
    const user = userEvent.setup()
    const { container } = renderApp('/local-dns')
    const records = await screen.findByRole('table', { name: 'Local records' })
    expect(screen.getByText('A name without a dot gets .home.arpa added.')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(screen.getByRole('button', { name: 'Add a record' }))
    await user.type(screen.getByLabelText('Name'), 'camera')
    await user.type(screen.getByLabelText('Value'), '192.168.1.60')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await within(records).findByText('camera.home.arpa')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add a zone' }))
    // Names under .alt and the like never go to a DNS server.
    await user.type(screen.getByLabelText('Zone'), 'iot.alt')
    await user.type(screen.getByLabelText('DNS servers'), '192.168.1.1, 192.168.1.2')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(
      screen.getByText('Names under localhost, invalid, onion and alt can’t be used here.'),
    ).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Zone'))
    await user.clear(screen.getByLabelText('DNS servers'))
    await user.type(screen.getByLabelText('Zone'), 'iot.lan')
    await user.type(screen.getByLabelText('DNS servers'), '192.168.1.1, 192.168.1.2')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    const zones = screen.getByRole('table', { name: 'Conditional forwarding' })
    expect(await within(zones).findByText('iot.lan')).toBeInTheDocument()
    expect(within(zones).getByText('192.168.1.1, 192.168.1.2')).toBeInTheDocument()
  })

  it('shows the server’s field error for a bad address', async () => {
    const user = userEvent.setup()
    renderApp('/local-dns')
    await screen.findByRole('table', { name: 'Local records' })
    await user.click(screen.getByRole('button', { name: 'Add a record' }))
    await user.type(screen.getByLabelText('Name'), 'camera')
    await user.type(screen.getByLabelText('Value'), 'not-an-ip')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByText('Check the highlighted fields.')).toBeInTheDocument()
    expect(screen.getByLabelText('Value')).toHaveAttribute('aria-invalid', 'true')
  })
})

describe('your account', () => {
  it('changes the password and checks the new one first', async () => {
    const user = userEvent.setup()
    const { container } = renderApp('/users')
    await screen.findByRole('heading', { name: 'Change password' })
    await expectNoAxeViolations(container)

    await user.type(screen.getByLabelText('Current password'), 'old password here')
    await user.type(screen.getByLabelText('New password'), 'short')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(screen.getByLabelText('New password')).toHaveAttribute('aria-invalid', 'true')

    await user.clear(screen.getByLabelText('New password'))
    await user.type(screen.getByLabelText('New password'), 'a much longer passphrase')
    await user.type(screen.getByLabelText('New password again'), 'a much longer passphrase')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Current password')).toHaveValue('')
    })
    expect(screen.getAllByText('Password changed.').length).toBeGreaterThan(0)
  })

  it('turns two-factor sign-in off and on again after asking for the password', async () => {
    const user = userEvent.setup()
    renderApp('/users')
    await screen.findByText('On, 10 recovery codes left')

    await user.click(screen.getByRole('button', { name: 'Turn off two-factor sign-in' }))
    expect(screen.getByLabelText('Your password')).toHaveFocus()
    await user.keyboard('wrong')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('Your password is wrong.')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Your password'))
    await user.type(screen.getByLabelText('Your password'), 'right one')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(await screen.findByRole('button', { name: 'Turn on two-factor sign-in' }))
    await user.type(screen.getByLabelText('Your password'), 'right one')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(
      await screen.findByRole('img', { name: 'QR code for your authenticator app' }),
    ).toBeInTheDocument()
    await user.type(screen.getByLabelText('Code from the app'), '246810')
    await user.click(screen.getByRole('button', { name: 'Turn on' }))

    const codes = await screen.findByRole('list', { name: 'Recovery codes' })
    expect(codes.querySelectorAll('li')).toHaveLength(10)
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(await screen.findByText('On, 10 recovery codes left')).toBeInTheDocument()
  })

  it('shows only your account to the read-only role', async () => {
    renderApp('/users?tab=users', viewer)
    await screen.findByRole('heading', { name: 'Change password' })
    expect(screen.queryByRole('link', { name: 'API tokens' })).toBeNull()
    expect(screen.queryByRole('table', { name: 'Users' })).toBeNull()
  })
})

describe('users', () => {
  it('adds a read-only user and removes them, but not yourself', async () => {
    const user = userEvent.setup()
    renderApp('/users?tab=users')
    const table = await screen.findByRole('table', { name: 'Users' })
    expect(within(table).queryByRole('button', { name: 'Remove admin' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Add a user' }))
    await user.type(screen.getByLabelText('Username'), 'guest')
    await user.type(screen.getByLabelText('Password'), 'guest password 1')
    await user.type(screen.getByLabelText('Password again'), 'guest password 1')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    const row = (await within(table).findByText('guest')).closest('tr') as HTMLElement
    expect(within(row).getByText('Read-only')).toBeInTheDocument()

    await user.click(within(row).getByRole('button', { name: 'Remove guest' }))
    await user.click(within(row).getByRole('button', { name: 'Yes, remove' }))
    await waitFor(() => {
      expect(within(table).queryByText('guest')).toBeNull()
    })
  })

  it('keeps at least one admin', async () => {
    const user = userEvent.setup()
    renderApp('/users?tab=users')
    const table = await screen.findByRole('table', { name: 'Users' })
    await user.click(within(table).getByRole('button', { name: 'Edit admin' }))
    await user.selectOptions(screen.getByLabelText('Role'), 'read_only')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('There must be at least one admin')).toBeInTheDocument()
  })
})

describe('API tokens', () => {
  it('shows a new token’s secret once', async () => {
    const user = userEvent.setup()
    const { container } = renderApp('/users?tab=tokens')
    const table = await screen.findByRole('table', { name: 'API tokens' })
    await user.click(screen.getByRole('button', { name: 'Create a token' }))
    await user.type(screen.getByLabelText('Name'), 'Backup script')
    await user.selectOptions(screen.getByLabelText('Allowed to'), 'read')
    await user.click(
      within(screen.getByRole('form')).getByRole('button', { name: 'Create a token' }),
    )

    const heading = await screen.findByRole('heading', { name: 'Copy the token for Backup script' })
    expect(heading).toHaveFocus()
    expect(screen.getByText(/^ruddi_/)).toBeInTheDocument()
    expect(within(table).getByText('Backup script')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByText(/^ruddi_/)).toBeNull()
  })
})

describe('tools', () => {
  it('explains a block and allows the domain with one click', async () => {
    const user = userEvent.setup()
    const { container, router } = renderApp('/tools')
    await screen.findByRole('heading', { name: 'Why is this blocked or allowed?' })
    await user.type(screen.getByLabelText('Domain'), 'ads.tracker.example')
    await user.click(screen.getByRole('button', { name: 'Check' }))

    expect(router.state.location.search).toEqual({ explain: 'ads.tracker.example' })
    expect(
      (await screen.findAllByText('ads.tracker.example is blocked for clients in Default.')).length,
    ).toBeGreaterThan(0)
    expect(screen.getByText('List: StevenBlack hosts')).toBeInTheDocument()
    expect(screen.getByText('||ads.tracker.example^')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(screen.getByRole('button', { name: 'Allow it for this group' }))
    expect(
      (await screen.findAllByText('ads.tracker.example is allowed for clients in Default.')).length,
    ).toBeGreaterThan(0)
    expect(screen.getByText('Your rule')).toBeInTheDocument()
  })

  it('opens from a blocked query in the query log', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/queries?status=blocked')
    const table = await screen.findByRole('table', { name: /queries/i })
    const [why] = within(table).getAllByRole('link', { name: /^Why was .* blocked\?$/ })
    if (!why) throw new Error('no “Why?” link')
    await user.click(why)
    await screen.findByRole('heading', { name: 'Why is this blocked or allowed?' })
    expect(router.state.location.pathname).toBe('/tools')
    expect(screen.getByLabelText('Domain')).not.toHaveValue('')
  })

  it('looks a name up through RuDDI and shows the answers', async () => {
    const user = userEvent.setup()
    renderApp('/tools')
    await screen.findByRole('heading', { name: 'DNS lookup' })
    await user.type(screen.getByLabelText('Name'), 'nas.home.arpa')
    await user.click(screen.getByRole('button', { name: 'Look up' }))
    const answers = await screen.findByRole('table', { name: 'Answers for nas.home.arpa A' })
    expect(within(answers).getByText('192.168.1.30')).toBeInTheDocument()
  })

  it('asks one server, and only an admin may name one not in the settings', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderApp('/tools')
    await screen.findByRole('heading', { name: 'DNS lookup' })
    await user.type(screen.getByLabelText('Name'), 'example.org')
    await user.click(
      screen.getByRole('radio', { name: 'One server of your choice, without filtering' }),
    )
    const pick = await screen.findByRole('combobox', { name: 'Server' })
    await waitFor(() => {
      expect(pick).toHaveValue('tls://9.9.9.9#dns.quad9.net')
    })
    await user.click(screen.getByRole('button', { name: 'Look up' }))
    expect(
      await screen.findByText('tls://9.9.9.9#dns.quad9.net', { selector: 'dd' }),
    ).toBeInTheDocument()
    expect(
      await (requests
        .filter((r) => r.url.endsWith('/tools/lookup'))
        .at(-1)
        ?.json() as Promise<unknown>),
    ).toEqual({
      name: 'example.org',
      type: 'A',
      via: 'server',
      server: 'tls://9.9.9.9#dns.quad9.net',
    })

    await user.selectOptions(pick, 'Another server…')
    const address = screen.getByLabelText('Address of the server')
    await user.type(address, 'tls://dns.example')
    await user.click(screen.getByRole('button', { name: 'Look up' }))
    expect(
      await screen.findByText('Add the name on its certificate after #, such as #dns.quad9.net.'),
    ).toBeInTheDocument()
    await expectNoAxeViolations(container)
    await user.clear(address)
    await user.type(address, '192.0.2.7')
    await user.click(screen.getByRole('button', { name: 'Look up' }))
    expect(await screen.findByText('SERVFAIL')).toBeInTheDocument()
    expect(screen.getByText('192.0.2.7', { selector: 'dd' })).toBeInTheDocument()
  })

  it('offers the read-only role only the servers in the settings', async () => {
    const user = userEvent.setup()
    renderApp('/tools', { mock: { signedInAs: 'viewer' } })
    await screen.findByRole('heading', { name: 'DNS lookup' })
    await user.click(
      screen.getByRole('radio', { name: 'One server of your choice, without filtering' }),
    )
    const pick = await screen.findByRole('combobox', { name: 'Server' })
    await waitFor(() => {
      expect(within(pick).getAllByRole('option').length).toBeGreaterThan(0)
    })
    expect(within(pick).queryByRole('option', { name: 'Another server…' })).toBeNull()
  })
})
