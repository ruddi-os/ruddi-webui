// SPDX-License-Identifier: AGPL-3.0-or-later
// The query log's list and time filters, and the live view: new queries come in
// at the top, the stream closes while the tab is hidden, and an end time rules
// it out.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const table = () => screen.getByRole('table', { name: 'DNS queries, newest first' })
const bodyRows = () => within(table()).getAllByRole('row').slice(1)
const shown = () => Number(/^(\d+) shown$/.exec(screen.getByText(/^\d+ shown$/).textContent)?.[1])

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

describe('query log filters', () => {
  it('filters by list and by time through the address', async () => {
    const user = userEvent.setup()
    const { router, requests } = renderApp('/queries')
    await screen.findByText('100 shown')

    await user.selectOptions(screen.getByLabelText('List'), 'StevenBlack hosts')
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ list: 'l1' })
    })
    await waitFor(() => {
      const reasons = bodyRows().map((row) => within(row).getAllByRole('cell')[5]?.textContent)
      expect(reasons.length).toBeGreaterThan(0)
      // A CNAME that the list blocks counts too.
      expect(
        reasons.every(
          (r = '') => r.startsWith('List: StevenBlack hosts') || r.startsWith('CNAME to'),
        ),
      ).toBe(true)
    })
    expect(requests.at(-1)?.url).toContain('list=l1')

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-20T08:30' } })
    const from = new Date('2026-12-20T08:30').toISOString()
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ list: 'l1', from })
    })
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-20T08:30')
    await waitFor(() => {
      expect(requests.at(-1)?.url).toContain(`from=${encodeURIComponent(from)}`)
    })

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => {
      expect(router.state.location.search).toEqual({})
    })
    expect(screen.getByLabelText('List')).toHaveValue('')
    expect(screen.getByLabelText('From')).toHaveValue('')
  })

  it('drops a time it cannot read from a bookmarked address', async () => {
    const { router } = renderApp('/queries?from=yesterday&to=2026-12-20T10:00:00Z')
    await screen.findByText(/^\d+ shown$|No queries match/)
    expect(router.state.location.search).toEqual({ to: '2026-12-20T10:00:00.000Z' })
  })
})

describe('live query log', () => {
  afterEach(() => {
    setVisibility('visible')
  })

  it('adds new queries at the top and pauses while the tab is hidden', async () => {
    const user = userEvent.setup()
    const { api, container } = renderApp('/queries', { mock: { signedIn: true, liveMs: 50 } })
    await screen.findByText('100 shown')
    const live = screen.getByRole('button', { name: 'Live' })
    expect(live).toHaveAttribute('aria-pressed', 'false')

    await user.click(live)
    expect(live).toHaveAttribute('aria-pressed', 'true')
    expect(
      await screen.findByText('New queries appear at the top as they come.'),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(shown()).toBeGreaterThan(100)
    })
    expect(api.liveStreams()).toBe(1)
    await expectNoAxeViolations(container)

    setVisibility('hidden')
    expect(screen.getByText('Paused while this tab is hidden.')).toBeInTheDocument()
    expect(api.liveStreams()).toBe(0)
    const before = shown()
    setVisibility('visible')
    await waitFor(() => {
      expect(api.liveStreams()).toBe(1)
    })
    await waitFor(() => {
      expect(shown()).toBeGreaterThan(before)
    })
    // Every entry once, newest first.
    const times = bodyRows().map((row) =>
      within(row).getAllByRole('cell')[0]?.querySelector('time'),
    )
    expect(times.length).toBe(shown())

    await user.click(live)
    expect(live).toHaveAttribute('aria-pressed', 'false')
    expect(api.liveStreams()).toBe(0)
  })

  it('says when the device allows no more live views', async () => {
    const user = userEvent.setup()
    const { api } = renderApp('/queries', { mock: { signedIn: true, liveMs: 50 } })
    await screen.findByText('100 shown')
    const others = Array.from({ length: 8 }, () =>
      api.live('/api/v1/queries/live', {
        onEntry: () => undefined,
        onState: () => undefined,
      }),
    )
    await user.click(screen.getByRole('button', { name: 'Live' }))
    expect(await screen.findByText(/The live view stopped\./)).toBeInTheDocument()
    others.forEach((close) => {
      close()
    })
    await user.click(screen.getByRole('button', { name: 'Start again' }))
    expect(
      await screen.findByText('New queries appear at the top as they come.'),
    ).toBeInTheDocument()
    expect(api.liveStreams()).toBe(1)
  })

  it('is off with an end time', async () => {
    renderApp('/queries?to=2026-12-20T10:00:00Z')
    const live = await screen.findByRole('button', { name: 'Live' })
    expect(live).toBeDisabled()
    expect(live).toHaveAccessibleDescription(
      'The live view shows only new queries, so it can’t be used with an end time.',
    )
  })
})
