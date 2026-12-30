// SPDX-License-Identifier: AGPL-3.0-or-later
// DNS settings: the upstream servers with their health and a test, how RuDDI
// answers, and privacy with a way to delete the history.
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { keys } from '../api/queries.ts'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const START = Date.parse('2026-12-28T12:00:00Z')
type Mock = NonNullable<Parameters<typeof renderApp>[1]>['mock']

function renderDns(path = '/upstreams', mock: Mock = {}) {
  let at = START
  const app = renderApp(path, { mock: { signedIn: true, now: () => at, ...mock } })
  return {
    ...app,
    later: async (ms: number) => {
      at += ms
      await app.queryClient.invalidateQueries({ queryKey: keys.upstreams })
    },
  }
}

const card = (name: string) => screen.getByRole('region', { name })
const sentBody = async (requests: Request[], method: string, path: string) =>
  (await requests
    .filter((r) => r.method === method && r.url.endsWith(path))
    .at(-1)
    ?.json()) as unknown

describe('DNS settings', () => {
  it('shows the default servers, their health, and tests one', async () => {
    const user = userEvent.setup()
    const { container } = renderDns()
    const servers = await screen.findByRole('region', { name: 'Upstream servers' })
    expect(screen.getByRole('link', { name: 'Upstream servers' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(servers).getByText('RuDDI default (Quad9)')).toBeInTheDocument()
    expect(within(servers).getByText('Default')).toBeInTheDocument()
    expect(within(servers).getByText('The fastest one')).toBeInTheDocument()
    expect(within(servers).getByText('1.8 s')).toBeInTheDocument()
    expect(within(servers).getAllByText('Answers')).toHaveLength(2)
    expect(within(servers).getByText('149.112.112.112')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(within(servers).getByRole('button', { name: 'Test 9.9.9.9' }))
    expect(await within(servers).findByText(/^Works\. It answered in/)).toBeInTheDocument()
  })

  it('switches to another service and waits for its health', async () => {
    const user = userEvent.setup()
    const { requests, later, container } = renderDns()
    await user.click(await screen.findByRole('button', { name: 'Change' }))
    const form = screen.getByRole('form', { name: 'Change the upstream servers' })
    expect(within(form).getByRole('radio', { name: 'RuDDI default (Quad9)' })).toBeChecked()
    await expectNoAxeViolations(container)

    await user.click(within(form).getByRole('radio', { name: 'Cloudflare for Families' }))
    await user.click(within(form).getByRole('radio', { name: 'In order' }))
    await user.selectOptions(within(form).getByLabelText('Wait for an answer'), '3000')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    const servers = await screen.findByRole('region', { name: 'Upstream servers' })
    expect(within(servers).getByText('Cloudflare for Families')).toBeInTheDocument()
    expect(within(servers).queryByText('Default')).not.toBeInTheDocument()
    expect(within(servers).getByText('In order')).toBeInTheDocument()
    expect(within(servers).getByText('3 s')).toBeInTheDocument()
    expect(within(servers).getAllByText('Checking…')).toHaveLength(2)
    expect(await sentBody(requests, 'PATCH', '/upstreams')).toEqual({
      servers: [
        'tls://1.1.1.3#family.cloudflare-dns.com',
        'tls://1.0.0.3#family.cloudflare-dns.com',
      ],
      selection: 'failover',
      timeoutMs: 3000,
    })

    await later(5000)
    expect(await within(servers).findAllByText('Answers')).toHaveLength(2)
  })

  it('checks your own servers before it saves them', async () => {
    const user = userEvent.setup()
    const { requests } = renderDns()
    await user.click(await screen.findByRole('button', { name: 'Change' }))
    const form = screen.getByRole('form', { name: 'Change the upstream servers' })
    await user.click(within(form).getByRole('radio', { name: 'Your own servers' }))
    // The list starts from the servers in use.
    expect(within(form).getByLabelText('Server 1')).toHaveValue('tls://9.9.9.9#dns.quad9.net')

    await user.clear(within(form).getByLabelText('Server 2'))
    await user.type(within(form).getByLabelText('Server 2'), 'dns.example.net')
    await user.click(within(form).getByRole('button', { name: 'Add a server' }))
    await user.type(within(form).getByLabelText('Server 3'), 'tls://9.9.9.9#dns.quad9.net')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(
      within(form).getByText(
        'Use the server’s address, not its name: RuDDI would need DNS to find it.',
      ),
    ).toBeInTheDocument()
    expect(within(form).getByText('This server is in the list twice.')).toBeInTheDocument()
    expect(requests.some((r) => r.method === 'PATCH')).toBe(false)

    // A server that never answers can be found before saving.
    await user.clear(within(form).getByLabelText('Server 3'))
    await user.type(within(form).getByLabelText('Server 3'), '192.0.2.53')
    await user.click(within(form).getByRole('button', { name: 'Test Server 3' }))
    expect(await within(form).findByText('Doesn’t work: No answer in 1.8 s')).toBeInTheDocument()
    expect(
      within(form).getByText(
        'Plain DNS isn’t encrypted: your internet provider can see every name you look up.',
      ),
    ).toBeInTheDocument()

    await user.click(within(form).getByRole('button', { name: 'Remove server 3' }))
    await user.clear(within(form).getByLabelText('Server 2'))
    await user.type(
      within(form).getByLabelText('Server 2'),
      'https://9.9.9.11/dns-query#dns11.quad9.net',
    )
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    const servers = await screen.findByRole('region', { name: 'Upstream servers' })
    expect(within(servers).getByText('Your own servers')).toBeInTheDocument()
    expect(within(servers).getByText('9.9.9.11')).toBeInTheDocument()
    expect(await sentBody(requests, 'PATCH', '/upstreams')).toMatchObject({
      servers: ['tls://9.9.9.9#dns.quad9.net', 'https://9.9.9.11/dns-query#dns11.quad9.net'],
    })
  })

  it('changes what a blocked name gets', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderDns('/upstreams?tab=answers')
    const blocked = await screen.findByRole('region', { name: 'Blocked names' })
    expect(within(blocked).getByText('The address 0.0.0.0, and :: for IPv6')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Who may ask' })).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(within(blocked).getByRole('button', { name: 'Change: Blocked names' }))
    // One editor at a time.
    expect(screen.getByRole('button', { name: 'Change: Protection' })).toBeDisabled()
    // The cache has a tab of its own.
    expect(screen.queryByRole('region', { name: 'Cache' })).not.toBeInTheDocument()
    const form = screen.getByRole('form', { name: 'Blocked names' })
    await user.click(within(form).getByRole('radio', { name: 'An address you choose' }))
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(form).getByLabelText('Address to give')).toHaveAccessibleDescription(
      /One IPv4 address/,
    )
    await user.type(within(form).getByLabelText('Address to give'), '192.168.1.2')
    await user.click(within(form).getByRole('checkbox', { name: /Also check the names/ }))
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    const after = await screen.findByRole('region', { name: 'Blocked names' })
    expect(within(after).getByText('192.168.1.2')).toBeInTheDocument()
    expect(await sentBody(requests, 'PATCH', '/dns/settings')).toEqual({
      responseMode: 'ip',
      responseIps: ['192.168.1.2'],
      blockTtlSeconds: 2,
      cnameInspection: false,
    })
  })

  it('shows the cache on its own tab and empties it', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderDns('/upstreams')
    await user.click(await screen.findByRole('link', { name: 'Cache' }))
    const cache = await screen.findByRole('region', { name: 'Cache' })
    expect(screen.getByRole('link', { name: 'Cache' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('region', { name: 'Blocked names' })).not.toBeInTheDocument()
    await expectNoAxeViolations(container)
    await user.click(within(cache).getByRole('button', { name: 'Empty the cache' }))
    await user.click(within(cache).getByRole('button', { name: 'Yes, empty it' }))
    expect(await within(cache).findByText('The cache is empty.')).toBeInTheDocument()
    expect(requests.some((r) => r.url.endsWith('/dns/flush-cache'))).toBe(true)
  })

  it('lets devices in its own networks ask, and keeps reserved names out', async () => {
    const user = userEvent.setup()
    const { requests } = renderDns('/upstreams?tab=answers')
    const who = await screen.findByRole('region', { name: 'Who may ask' })
    expect(within(who).getByText('RuDDI’s own networks')).toBeInTheDocument()
    expect(within(who).getByText('May ask')).toBeInTheDocument()

    await user.click(within(who).getByRole('button', { name: 'Change: Who may ask' }))
    const form = screen.getByRole('form', { name: 'Who may ask' })
    const domain = within(form).getByLabelText('Domain of local names')
    await user.clear(domain)
    await user.type(domain, 'home.alt')
    const own = within(form).getByRole('checkbox', {
      name: 'Devices in RuDDI’s own networks may ask too',
    })
    expect(own).toHaveAccessibleDescription(/public IPv6 network/)
    await user.click(own)
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(
      within(form).getByText('Names under localhost, invalid, onion and alt can’t be used here.'),
    ).toBeInTheDocument()
    expect(requests.some((r) => r.method === 'PATCH')).toBe(false)

    await user.clear(domain)
    await user.type(domain, 'home.arpa')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    const after = await screen.findByRole('region', { name: 'Who may ask' })
    expect(within(after).getByText('Only if listed above')).toBeInTheDocument()
    expect(await sentBody(requests, 'PATCH', '/dns/settings')).toMatchObject({
      localDomain: 'home.arpa',
      allowLocalNetworks: false,
    })
  })

  it('keeps answers as long as you set, and never some names', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderDns('/upstreams?tab=cache')
    const keep = await screen.findByRole('region', { name: 'What is kept, and for how long' })
    expect(within(keep).getByText('As long as the server says')).toBeInTheDocument()
    expect(within(keep).getByText('1 day')).toBeInTheDocument()
    expect(within(keep).getByText('1 hour')).toBeInTheDocument()

    // Saving without a change sends nothing, so the cache stays.
    await user.click(
      within(keep).getByRole('button', { name: 'Change: What is kept, and for how long' }),
    )
    let form = screen.getByRole('form', { name: 'What is kept, and for how long' })
    expect(within(form).getByText('Saving a change here empties the cache.')).toBeInTheDocument()
    await expectNoAxeViolations(container)
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await screen.findByRole('region', { name: 'What is kept, and for how long' })
    expect(requests.some((r) => r.method === 'PATCH')).toBe(false)

    await user.click(screen.getByRole('button', { name: 'Change: What is kept, and for how long' }))
    form = screen.getByRole('form', { name: 'What is kept, and for how long' })
    const least = within(form).getByLabelText('Keep answers at least')
    await user.clear(least)
    await user.type(least, '2')
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'Keep answers at least: unit' }),
      'hours',
    )
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(form).getByText('Give 0 seconds to 1 hour.')).toBeInTheDocument()

    await user.clear(least)
    await user.type(least, '5')
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'Keep answers at least: unit' }),
      'minutes',
    )
    const most = within(form).getByLabelText('Keep answers at most')
    await user.clear(most)
    await user.type(most, '12')
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'Keep answers at most: unit' }),
      'hours',
    )
    await user.type(within(form).getByLabelText('Names that are never kept'), 'Bank.Example.')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    const after = await screen.findByRole('region', { name: 'What is kept, and for how long' })
    expect(within(after).getByText('5 minutes')).toBeInTheDocument()
    expect(within(after).getByText('12 hours')).toBeInTheDocument()
    expect(within(after).getByText('bank.example')).toBeInTheDocument()
    expect(await sentBody(requests, 'PATCH', '/dns/settings')).toEqual({
      cacheMinTtlSeconds: 300,
      cacheMaxTtlSeconds: 43200,
      cacheExclude: ['bank.example'],
    })
  })

  it('sets how long old answers may be used', async () => {
    const user = userEvent.setup()
    renderDns('/upstreams?tab=cache')
    const cache = await screen.findByRole('region', { name: 'Cache' })
    expect(within(cache).getByText('Use old answers for at most')).toBeInTheDocument()
    await user.click(within(cache).getByRole('button', { name: 'Change: Cache' }))
    const form = screen.getByRole('form', { name: 'Cache' })
    const stale = within(form).getByLabelText('Use old answers for at most')
    await user.clear(stale)
    await user.type(stale, '30')
    const unit = within(form).getByRole('combobox', { name: 'Use old answers for at most: unit' })
    expect(unit).toHaveValue('days')
    await user.selectOptions(unit, 'seconds')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(form).findByText('Give 1 minute to 7 days.')).toBeInTheDocument()
    await user.clear(stale)
    await user.type(stale, '2')
    await user.selectOptions(unit, 'days')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    const after = await screen.findByRole('region', { name: 'Cache' })
    expect(within(after).getByText('2 days')).toBeInTheDocument()

    // Without old answers the time doesn't matter, so it isn't shown.
    await user.click(within(after).getByRole('button', { name: 'Change: Cache' }))
    await user.click(
      within(screen.getByRole('form', { name: 'Cache' })).getByRole('checkbox', {
        name: 'Answer from old entries when no server answers',
      }),
    )
    expect(screen.queryByLabelText('Use old answers for at most')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const off = await screen.findByRole('region', { name: 'Cache' })
    expect(within(off).queryByText('Use old answers for at most')).not.toBeInTheDocument()
  })

  it('shows the server’s refusal at the field', async () => {
    const user = userEvent.setup()
    renderDns('/upstreams?tab=answers')
    const protection = await screen.findByRole('region', { name: 'Protection' })
    await user.click(within(protection).getByRole('button', { name: 'Change: Protection' }))
    const form = screen.getByRole('form', { name: 'Protection' })
    const limit = within(form).getByLabelText('Queries per minute from one device')
    await user.clear(limit)
    await user.type(limit, '5000000')
    await user.click(within(form).getByRole('checkbox', { name: 'Apple’s iCloud Private Relay' }))
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(form).findByText('Give 0 to 1000000.')).toBeInTheDocument()
    expect(within(form).getByRole('alert')).toHaveTextContent('Check the highlighted fields.')

    await user.clear(limit)
    await user.type(limit, '0')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    const after = await screen.findByRole('region', { name: 'Protection' })
    expect(within(after).getByText('No limit')).toBeInTheDocument()
    expect(within(after).getByText('Apple’s iCloud Private Relay: Off')).toBeInTheDocument()
  })

  it('keeps less, and deletes what it has', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderDns('/upstreams?tab=privacy')
    const level = await screen.findByRole('region', { name: 'What RuDDI keeps' })
    expect(within(level).getByRole('radio', { name: 'Everything' })).toBeChecked()
    const keep = card('How long and what not')
    expect(within(keep).getByText('Automatic, now 7 days')).toBeInTheDocument()
    expect(within(keep).getByText('Automatic, now 64 MiB')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(within(level).getByRole('radio', { name: 'Only counts' }))
    expect(await sentBody(requests, 'PATCH', '/privacy')).toEqual({ level: 'totals' })
    expect(await within(keep).findByText('Automatic, now 0 days')).toBeInTheDocument()

    await user.click(within(keep).getByRole('button', { name: 'Change' }))
    const form = screen.getByRole('form', { name: 'How long and what not' })
    await user.clear(within(form).getByLabelText('Largest size'))
    await user.type(within(form).getByLabelText('Largest size'), '4')
    await user.type(within(form).getByLabelText('Devices that are never recorded'), 'laptop')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(form).getByText('Give 0, or a whole number from 8.')).toBeInTheDocument()
    expect(
      within(form).getByText('Give addresses or networks, separated by commas.'),
    ).toBeInTheDocument()
    await user.clear(within(form).getByLabelText('Largest size'))
    await user.type(within(form).getByLabelText('Largest size'), '128')
    await user.clear(within(form).getByLabelText('Devices that are never recorded'))
    await user.type(within(form).getByLabelText('Devices that are never recorded'), '192.168.1.50')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    const after = await screen.findByRole('region', { name: 'How long and what not' })
    expect(within(after).getByText('128 MiB')).toBeInTheDocument()
    expect(within(after).getByText('192.168.1.50')).toBeInTheDocument()

    const clear = card('Clear the history')
    await user.click(within(clear).getByRole('button', { name: 'Clear the query log' }))
    await user.click(within(clear).getByRole('button', { name: 'Yes, delete' }))
    expect(
      await within(clear).findByText('The query log and statistics are deleted.'),
    ).toBeInTheDocument()
    expect(requests.some((r) => r.method === 'DELETE' && r.url.endsWith('/queries'))).toBe(true)
  })

  it('shows a read-only role the settings but no controls', async () => {
    renderDns('/upstreams', { signedIn: false, signedInAs: 'viewer' })
    const servers = await screen.findByRole('region', { name: 'Upstream servers' })
    expect(screen.getByText('Your role can view this page but not change it.')).toBeInTheDocument()
    expect(within(servers).queryByRole('button')).not.toBeInTheDocument()
    expect(within(servers).queryByRole('columnheader', { name: 'Test' })).not.toBeInTheDocument()
  })

  it('shows a read-only role privacy without controls', async () => {
    renderDns('/upstreams?tab=privacy', { signedIn: false, signedInAs: 'viewer' })
    const level = await screen.findByRole('region', { name: 'What RuDDI keeps' })
    expect(within(level).getByRole('radio', { name: 'Everything' })).toBeDisabled()
    expect(screen.queryByRole('region', { name: 'Clear the history' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument()
  })
})
