// SPDX-License-Identifier: AGPL-3.0-or-later
// The DHCP page: off on a new device, turned on only with a fixed address, silent
// while the router still serves, and the devices and addresses it hands out.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { keys } from '../api/queries.ts'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const START = Date.parse('2026-12-28T12:00:00Z')
type Mock = NonNullable<Parameters<typeof renderApp>[1]>['mock']

/** The app with a device clock that the test moves on. */
function renderDhcp(mock: Mock = {}, path = '/dhcp') {
  let at = START
  const app = renderApp(path, { mock: { signedIn: true, now: () => at, ...mock } })
  return {
    ...app,
    later: async (ms: number) => {
      at += ms
      await app.queryClient.invalidateQueries({ queryKey: keys.dhcp })
    },
  }
}

const server = () => screen.getByRole('region', { name: 'DHCP server' })
const networks = () => screen.getByRole('region', { name: 'Networks' })

async function addSuggestedNetwork(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Add a network' }))
  const form = screen.getByRole('form', { name: 'Add a network' })
  await user.click(within(form).getByRole('button', { name: 'Add' }))
  return within(networks()).findByRole('heading', { name: 'Wired port: 192.168.1.0/24' })
}

describe('DHCP', () => {
  it('starts off and suggests a network from the device’s own address', async () => {
    const user = userEvent.setup()
    const { container, requests } = renderDhcp()
    await screen.findByRole('region', { name: 'DHCP server' })
    expect(within(server()).getByText('Off')).toBeInTheDocument()
    expect(within(server()).getByRole('button', { name: 'Turn on DHCP' })).toBeDisabled()
    // The front page says DHCP is off and points to the guide.
    expect(
      within(server()).getByText(/The DHCP server is off, so RuDDI gives out no addresses/),
    ).toBeInTheDocument()
    expect(within(server()).getByRole('link', { name: 'Open the guide' })).toHaveAttribute(
      'href',
      '/dhcp?tab=guide',
    )
    expect(screen.getByText('DHCP is off, so RuDDI gives out no addresses.')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(screen.getByRole('button', { name: 'Add a network' }))
    const form = screen.getByRole('form', { name: 'Add a network' })
    expect(within(form).getByLabelText('Network')).toHaveValue('192.168.1.0/24')
    expect(within(form).getByLabelText('First address to give out')).toHaveValue('192.168.1.100')
    expect(within(form).getByLabelText('Last address to give out')).toHaveValue('192.168.1.199')
    expect(within(form).getByLabelText('Router')).toHaveValue('192.168.1.1')
    expect(within(form).getByLabelText('Lease time')).toHaveValue('86400')
    await expectNoAxeViolations(container)
    await user.click(within(form).getByRole('button', { name: 'Add' }))

    expect(
      await within(networks()).findByRole('heading', { name: 'Wired port: 192.168.1.0/24' }),
    ).toBeInTheDocument()
    const sent = requests.find((r) => r.method === 'POST' && r.url.endsWith('/dhcp/scopes'))
    expect(await sent?.json()).toMatchObject({
      name: 'lan',
      interface: 'ethernet',
      subnet: '192.168.1.0/24',
      rangeStart: '192.168.1.100',
      rangeEnd: '192.168.1.199',
      router: '192.168.1.1',
      dnsServers: [],
      domain: null,
      leaseSeconds: 86400,
      rapidCommit: true,
    })
    // The address from the router would be gone once the router stops serving.
    expect(
      within(networks()).getByText(/Not fixed\. RuDDI would lose its address/),
    ).toBeInTheDocument()
    expect(
      within(networks()).getByRole('link', { name: 'Open the Connection page' }),
    ).toHaveAttribute('href', '/network')
    expect(within(server()).getByRole('button', { name: 'Turn on DHCP' })).toBeDisabled()
  })

  it('shows the steps to move DHCP from the router in a guide of its own', async () => {
    const user = userEvent.setup()
    const { container } = renderDhcp()
    await user.click(await screen.findByRole('link', { name: 'Open the guide' }))
    const guide = await screen.findByRole('region', { name: 'Move DHCP to RuDDI' })
    expect(screen.getByRole('link', { name: 'Guide' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('region', { name: 'DHCP server' })).not.toBeInTheDocument()
    // A fixed address, a network and turning DHCP on are still to do; the router
    // can't be seen from here.
    await waitFor(() => {
      expect(within(guide).getAllByText('To do')).toHaveLength(3)
    })
    expect(within(guide).getByText('Turn DHCP off in your router')).toBeInTheDocument()
    expect(within(guide).getByRole('link', { name: 'Open the Connection page' })).toHaveAttribute(
      'href',
      '/network',
    )
    await expectNoAxeViolations(container)

    const [toServer] = within(guide).getAllByRole('link', { name: 'Open the Server tab' })
    if (!toServer) throw new Error('no link to the Server tab')
    await user.click(toServer)
    await addSuggestedNetwork(user)
    await user.click(screen.getByRole('link', { name: 'Guide' }))
    const again = await screen.findByRole('region', { name: 'Move DHCP to RuDDI' })
    expect(within(again).getAllByText('To do')).toHaveLength(2)
    expect(within(again).getAllByText('Done')).toHaveLength(1)
  })

  it('stays silent while the router serves and starts once it no longer answers', async () => {
    const user = userEvent.setup()
    const { requests, later } = renderDhcp({ fixedAddress: true })
    await addSuggestedNetwork(user)
    expect(within(networks()).getByText('Fixed')).toBeInTheDocument()

    await user.click(within(server()).getByRole('button', { name: 'Turn on DHCP' }))
    expect(within(server()).getByText('Is DHCP off in your router?')).toBeInTheDocument()
    await user.click(within(server()).getByRole('button', { name: 'Yes, turn on' }))
    expect(await within(server()).findByText('Starting…')).toBeInTheDocument()
    // The question was answered: turning off asks its own, later.
    expect(within(server()).getByRole('button', { name: 'Turn off DHCP' })).toBeInTheDocument()
    const turnOn = requests.find((r) => r.method === 'PATCH' && r.url.endsWith('/dhcp'))
    expect(await turnOn?.json()).toEqual({ enabled: true })

    await later(2000)
    expect(
      await within(networks()).findByText('Looking for other DHCP servers…'),
    ).toBeInTheDocument()
    await later(6000)
    expect(
      await within(networks()).findByText('Silent: another DHCP server answers'),
    ).toBeInTheDocument()
    expect(
      within(networks()).getByText(
        '192.168.1.1 still gives out addresses. Turn DHCP off there, then look again.',
      ),
    ).toBeInTheDocument()

    // The owner turns the router's DHCP off and asks RuDDI to look again.
    await user.click(within(networks()).getByRole('button', { name: 'Look again' }))
    expect(requests.some((r) => r.method === 'POST' && r.url.endsWith('/dhcp/check'))).toBe(true)
    await later(7000)
    expect(await within(networks()).findByText('Serving')).toBeInTheDocument()
    const leases = screen.getByRole('group', { name: 'Addresses in use' })
    expect(await within(leases).findByText('annas-iphone')).toBeInTheDocument()
    expect(within(networks()).getByText('5 of 100')).toBeInTheDocument()
  })

  it('keeps and forgets addresses of devices', async () => {
    const user = userEvent.setup()
    const { container, requests } = renderDhcp({ dhcpServing: true })
    const leases = await screen.findByRole('group', { name: 'Addresses in use' })
    const tv = (await within(leases).findByText('192.168.1.100')).closest('tr')
    if (!tv) throw new Error('no row for the TV')
    expect(within(tv).getByText('lg-webos-tv')).toBeInTheDocument()
    expect(within(leases).getByText('Fixed')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(within(tv).getByRole('button', { name: 'Keep 192.168.1.100 for lg-webos-tv' }))
    const devices = screen.getByRole('group', { name: 'Known devices' })
    expect(await within(devices).findByText('lg-webos-tv')).toBeInTheDocument()
    const kept = requests.find((r) => r.method === 'POST' && r.url.endsWith('/dhcp/hosts'))
    expect(await kept?.json()).toEqual({
      mac: 'a8:23:fe:10:22:01',
      name: 'lg-webos-tv',
      ip: '192.168.1.100',
    })

    await user.click(
      within(leases).getByRole('button', { name: 'Forget the lease of 192.168.1.101' }),
    )
    await user.click(within(leases).getByRole('button', { name: 'Yes, forget' }))
    await waitFor(() => {
      expect(within(leases).queryByText('192.168.1.101')).toBeNull()
    })
    expect(
      requests.some((r) => r.method === 'DELETE' && r.url.endsWith('/dhcp/leases/192.168.1.101')),
    ).toBe(true)
  })

  it('says why a change is refused and turns off', async () => {
    const user = userEvent.setup()
    renderDhcp({ dhcpServing: true })
    await screen.findByRole('region', { name: 'Networks' })
    const scope = await within(networks()).findByRole('region', {
      name: 'Wired port: 192.168.1.0/24',
    })
    // After a refusal the question stays open, so the owner can try again.
    const remove = async () => {
      const ask = within(scope).queryByRole('button', { name: 'Remove lan' })
      if (ask) await user.click(ask)
      await user.click(within(scope).getByRole('button', { name: 'Yes, remove' }))
    }
    await remove()
    expect(
      await within(networks()).findByText('Turn DHCP off before you remove its last network'),
    ).toBeInTheDocument()

    await user.click(within(server()).getByRole('button', { name: 'Turn off DHCP' }))
    await user.click(within(server()).getByRole('button', { name: 'Yes, turn off' }))
    expect(await within(server()).findByText('Off')).toBeInTheDocument()
    expect(
      await screen.findByText('DHCP is off, so RuDDI gives out no addresses.'),
    ).toBeInTheDocument()

    await remove()
    expect(
      await within(networks()).findByText(
        'Devices have a fixed address in this network. Change or remove their fixed addresses first: nas.',
      ),
    ).toBeInTheDocument()
  })

  it('checks a network before it is saved', async () => {
    const user = userEvent.setup()
    renderDhcp({ dhcpServing: true })
    await user.click(await screen.findByRole('button', { name: 'Change network lan' }))
    const form = screen.getByRole('form', { name: 'Change network lan' })
    await user.clear(within(form).getByLabelText('Network'))
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(
      within(form).getByText('Give the network with its prefix, such as 192.168.1.0/24.'),
    ).toBeInTheDocument()

    await user.type(within(form).getByLabelText('Network'), '192.168.1.0/24')
    const first = within(form).getByLabelText('First address to give out')
    await user.clear(first)
    await user.type(first, '192.168.2.5')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(
      await within(form).findByText('192.168.2.5 is not a device address in the subnet.'),
    ).toBeInTheDocument()
  })

  it('lists devices turned away when only known devices get an address', async () => {
    const user = userEvent.setup()
    renderDhcp({ dhcpServing: true })
    await user.click(await screen.findByRole('button', { name: 'Change network lan' }))
    const form = screen.getByRole('form', { name: 'Change network lan' })
    await user.click(
      within(form).getByRole('checkbox', { name: 'Give addresses only to known devices' }),
    )
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    const away = await screen.findByRole('region', { name: 'Turned-away devices' })
    await user.click(within(away).getByRole('button', { name: 'Add Pixel-8 as a known device' }))
    const editor = screen.getByRole('form', { name: 'Add a device' })
    expect(within(editor).getByLabelText('MAC address')).toHaveValue('06:8d:1e:f2:47:9b')
    expect(within(editor).getByLabelText(/^Name/)).toHaveValue('pixel-8')
    await user.click(within(editor).getByRole('button', { name: 'Add' }))
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Turned-away devices' })).toBeNull()
    })
  })

  it('keeps RuDDI’s fixed address while it serves', async () => {
    const user = userEvent.setup()
    renderDhcp({ dhcpServing: true }, '/network')
    await user.click(await screen.findByRole('button', { name: 'Change the wired port' }))
    const form = screen.getByRole('form', { name: 'Change the wired port' })
    await user.click(within(form).getByRole('radio', { name: 'From the router' }))
    await user.click(within(form).getByRole('button', { name: 'Try these settings' }))
    expect(
      await within(form).findByText(
        'This device is the DHCP server of 192.168.1.0/24 and needs a fixed address there. Turn DHCP off first.',
      ),
    ).toBeInTheDocument()
  })

  it('shows a read-only role everything but the controls', async () => {
    renderDhcp({ dhcpServing: true, signedIn: false, signedInAs: 'viewer' })
    await screen.findByRole('region', { name: 'Networks' })
    expect(await within(networks()).findByText('Serving')).toBeInTheDocument()
    expect(screen.getByText('Your role can view this page but not change it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Turn off DHCP' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add a network' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Keep / })).toBeNull()
  })
})
