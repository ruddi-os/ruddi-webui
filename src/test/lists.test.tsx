// SPDX-License-Identifier: AGPL-3.0-or-later
// Lists: adding well-known lists from the catalog, the warning when the lists
// don't fit the device, and the way from a list to its queries.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const lastBody = async (requests: Request[], path: string) =>
  (await requests
    .filter((r) => r.method === 'POST' && new URL(r.url).pathname === path)
    .at(-1)
    ?.json()) as unknown

describe('Lists', () => {
  it('adds a well-known list from the catalog', async () => {
    const user = userEvent.setup()
    const { requests, container } = renderApp('/lists')
    await screen.findByRole('table', { name: 'List subscriptions' })
    const pick = screen.getByRole('button', { name: 'Pick from well-known lists' })
    await user.click(pick)
    expect(pick).toHaveAttribute('aria-expanded', 'true')
    const catalog = await screen.findByRole('region', { name: 'Well-known lists' })
    expect(await within(catalog).findByText(/tried on Dec 28, 2026/)).toBeInTheDocument()
    await expectNoAxeViolations(container)

    // This board runs the standard profile, so these two are a good start.
    const ads = within(catalog).getByRole('region', { name: 'Ads and trackers' })
    const normal = within(ads).getByText('Multi Normal (HaGeZi)').closest('li')
    expect(normal).not.toBeNull()
    expect(
      within(normal as HTMLElement).getByText('Good start for this device'),
    ).toBeInTheDocument()
    expect(within(catalog).getAllByText('Good start for this device')).toHaveLength(2)
    expect(
      within(normal as HTMLElement).getByRole('link', {
        name: 'Home page of Multi Normal (HaGeZi)',
      }),
    ).toHaveAttribute('href', 'https://github.com/hagezi/dns-blocklists')
    expect(within(catalog).getByText('Allowlists')).toBeInTheDocument()

    await user.click(within(catalog).getByRole('button', { name: 'Add Multi Normal (HaGeZi)' }))
    expect(await within(catalog).findByRole('status')).toHaveTextContent(
      'Multi Normal (HaGeZi) is added and downloads now.',
    )
    expect(await lastBody(requests, '/api/v1/lists')).toEqual({
      url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/multi.txt',
      kind: 'block',
      name: 'Multi Normal (HaGeZi)',
      groups: ['default'],
    })
    await waitFor(() => {
      expect(within(normal as HTMLElement).getByText('Added')).toBeInTheDocument()
    })
    const table = screen.getByRole('table', { name: 'List subscriptions' })
    expect(await within(table).findByText('Multi Normal (HaGeZi)')).toBeInTheDocument()

    await user.click(within(catalog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('region', { name: 'Well-known lists' })).not.toBeInTheDocument()
    expect(pick).toHaveFocus()
  })

  it('warns when the lists together are too large for the device', async () => {
    const user = userEvent.setup()
    let time = Date.parse('2026-12-28T12:00:00Z')
    renderApp('/lists', { mock: { signedIn: true, build: 'rpi1', now: () => time } })
    await screen.findByRole('table', { name: 'List subscriptions' })
    await user.click(screen.getByRole('button', { name: 'Pick from well-known lists' }))
    const catalog = await screen.findByRole('region', { name: 'Well-known lists' })
    // A Pi Zero runs the lite profile.
    const light = (await within(catalog).findByText('Multi Light (HaGeZi)')).closest('li')
    expect(within(light as HTMLElement).getByText('Good start for this device')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    for (const name of ['Gambling (HaGeZi)', 'Threat Intelligence Feeds, full (HaGeZi)']) {
      await user.click(within(catalog).getByRole('button', { name: `Add ${name}` }))
      await within(catalog).findByText(`${name} is added and downloads now.`)
    }
    time += 4000
    const alert = await screen.findByRole('alert', {}, { timeout: 5000 })
    expect(alert).toHaveTextContent('The lists together don’t fit in this device’s memory.')
    expect(alert).toHaveTextContent('too many rules: more than 1000000')
  })

  it('links each list to its queries', async () => {
    renderApp('/lists')
    const table = await screen.findByRole('table', { name: 'List subscriptions' })
    expect(
      within(table).getByRole('link', { name: 'Queries of StevenBlack hosts' }),
    ).toHaveAttribute('href', '/queries?list=l1')
  })
})
