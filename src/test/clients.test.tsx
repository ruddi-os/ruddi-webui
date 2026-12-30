// SPDX-License-Identifier: AGPL-3.0-or-later
// The device list: makers, made-up MAC addresses, addresses from RuDDI's DHCP
// server, and devices that were only seen on the network.
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

describe('Clients and devices', () => {
  it('shows makers, made-up addresses and DHCP', async () => {
    const { container } = renderApp('/clients')
    const table = await screen.findByRole('table', { name: 'Clients' })
    const row = (name: string) => {
      const cell = within(table).getByText(name)
      const tr = cell.closest('tr')
      if (!tr) throw new Error(`no row for ${name}`)
      return within(tr)
    }
    expect(row('nas.home.arpa').getByText('Fixed address from RuDDI')).toBeInTheDocument()
    expect(row('nas.home.arpa').getByText('Synology')).toBeInTheDocument()
    expect(row('192.168.1.57').getAllByText('192.168.1.57').length).toBeGreaterThan(0)
    expect(row('192.168.1.57').getByText('Made-up address')).toHaveAttribute(
      'title',
      expect.stringMatching(/makes up its MAC address/),
    )
    // Seen on the network without asking anything.
    expect(row('printer.home.arpa').getByText('Brother')).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })
})
