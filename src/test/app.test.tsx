// SPDX-License-Identifier: AGPL-3.0-or-later
// Whole-app tests: router, query cache, i18n and pages against the mock API.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

describe('sign-in', () => {
  it('sends a visitor without a session to the sign-in page and back after signing in', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/lists', { mock: {} })

    await screen.findByRole('heading', { name: 'Sign in' })
    expect(router.state.location.pathname).toBe('/login')
    expect(router.state.location.search).toEqual({ redirect: '/lists' })

    await user.type(screen.getByLabelText('Username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'secret')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    // The code has its own step, after the password check.
    await screen.findByRole('heading', { name: 'Two-factor sign-in' })
    expect(screen.queryByLabelText('Password')).toBeNull()
    expect(screen.getByLabelText('Code')).toHaveFocus()
    await user.keyboard('123456')
    await user.click(screen.getByRole('button', { name: 'Verify' }))

    await screen.findByRole('heading', { name: 'Lists and groups', level: 1 })
    expect(router.state.location.pathname).toBe('/lists')
  })

  it('shows an error for a wrong password', async () => {
    const user = userEvent.setup()
    renderApp('/login', { mock: {} })
    await user.type(await screen.findByLabelText('Username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong username or password.')
  })

  it('keeps the code step after a wrong code and goes back on request', async () => {
    const user = userEvent.setup()
    renderApp('/login', { mock: {} })
    await user.type(await screen.findByLabelText('Username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'secret')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await user.type(await screen.findByLabelText('Code'), '000000')
    await user.click(screen.getByRole('button', { name: 'Verify' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong code.')
    expect(screen.getByLabelText('Code')).toHaveValue('')

    await user.click(screen.getByRole('button', { name: 'Back' }))
    await screen.findByRole('heading', { name: 'Sign in' })
    // The password is not kept between the steps.
    expect(screen.getByLabelText('Password')).toHaveValue('')
  })

  it('signs in with a recovery code when the device clock is not set', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/login', { mock: { clockUnsynced: true } })
    await user.type(await screen.findByLabelText('Username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'secret')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await user.type(await screen.findByLabelText('Code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('clock isn’t set yet')

    await user.click(screen.getByRole('button', { name: 'Use a recovery code' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('Recovery code')).toHaveFocus()
    await user.keyboard('ABCD-2345')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    await screen.findByRole('heading', { name: 'Dashboard', level: 1 })
    expect(router.state.location.pathname).toBe('/')
  })

  it('starts again from the password when the code step expires', async () => {
    const user = userEvent.setup()
    let clock = Date.parse('2026-12-21T12:00:00Z')
    renderApp('/login', { mock: { now: () => clock } })
    await user.type(await screen.findByLabelText('Username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'secret')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await screen.findByLabelText('Code')

    clock += 6 * 60_000
    await user.keyboard('123456')
    await user.click(screen.getByRole('button', { name: 'Verify' }))

    await screen.findByRole('heading', { name: 'Sign in' })
    expect(screen.getByRole('alert')).toHaveTextContent('Sign-in took too long.')
  })

  it('ignores a redirect to another site', async () => {
    const { router } = renderApp('/login?redirect=https%3A%2F%2Fevil.example', { mock: {} })
    await screen.findByRole('heading', { name: 'Sign in' })
    expect(router.state.location.search).toEqual({ redirect: undefined })
  })

  it('returns to the sign-in page when the session ends, without a redirect loop', async () => {
    const { api, queryClient, router } = renderApp('/queries?status=blocked')
    await screen.findByRole('heading', { name: 'Query log', level: 1 })
    api.expireSession()
    await queryClient.invalidateQueries({ queryKey: ['blocking'] })
    await screen.findByRole('heading', { name: 'Sign in' })
    expect(router.state.location.search).toEqual({ redirect: '/queries?status=blocked' })
  })

  it('has no accessibility violations', async () => {
    const user = userEvent.setup()
    const { container } = renderApp('/login', { mock: {} })
    await screen.findByRole('heading', { name: 'Sign in' })
    await expectNoAxeViolations(container)

    await user.type(screen.getByLabelText('Username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'secret')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await screen.findByRole('heading', { name: 'Two-factor sign-in' })
    await expectNoAxeViolations(container)
  })
})

describe('dashboard', () => {
  it('shows the counters, chart, top lists and device', async () => {
    const { container } = renderApp('/')
    await screen.findByRole('heading', { name: 'Dashboard', level: 1 })
    expect(await screen.findByText(/of all queries$/)).toBeInTheDocument()
    expect(
      await screen.findByRole('group', { name: /allowed and .* blocked queries/ }),
    ).toBeInTheDocument()
    expect(await screen.findByRole('list', { name: 'Top blocked domains' })).toBeInTheDocument()
    expect(await screen.findByText('Raspberry Pi 4 Model B Rev 1.5')).toBeInTheDocument()
    await expectNoAxeViolations(container)
  })

  it('shows the chart as a table on request', async () => {
    const user = userEvent.setup()
    renderApp('/')
    await user.click(await screen.findByRole('button', { name: 'Show as table' }))
    const table = screen.getByRole('table', { name: 'Queries per hour' })
    // A header row plus 24 hours.
    expect(within(table).getAllByRole('row')).toHaveLength(25)
  })
})

describe('blocking control', () => {
  it('pauses and resumes blocking', async () => {
    const user = userEvent.setup()
    renderApp('/')
    expect(await screen.findByText('Blocking on')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Pause blocking' }))
    const panel = screen.getByRole('dialog', { name: 'Pause blocking for' })
    await user.click(within(panel).getByRole('button', { name: '5 minutes' }))

    expect(await screen.findByText(/^Paused until/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Resume blocking' }))
    expect(await screen.findByText('Blocking on')).toBeInTheDocument()
  })

  it('closes the pause panel with Escape and returns focus', async () => {
    const user = userEvent.setup()
    renderApp('/')
    const button = await screen.findByRole('button', { name: 'Pause blocking' })
    await user.click(button)
    expect(screen.getByRole('dialog', { name: 'Pause blocking for' })).toBeVisible()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Pause blocking for' })).toBeNull()
    expect(button).toHaveFocus()
  })

  it('is disabled for the read-only role', async () => {
    const user = userEvent.setup()
    renderApp('/login', { mock: {} })
    await user.type(await screen.findByLabelText('Username'), 'viewer')
    await user.type(screen.getByLabelText('Password'), 'secret')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await screen.findByRole('heading', { name: 'Dashboard', level: 1 })
    expect(await screen.findByRole('button', { name: 'Pause blocking' })).toBeDisabled()
  })
})

describe('query log', () => {
  it('filters by status through the URL', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/queries')
    const table = await screen.findByRole('table', { name: 'DNS queries, newest first' })
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(50)

    await user.selectOptions(screen.getByLabelText('Status'), 'blocked')
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ status: 'blocked' })
    })
    await waitFor(() => {
      const statuses = within(screen.getByRole('table', { name: 'DNS queries, newest first' }))
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[4]?.textContent)
      expect(statuses.length).toBeGreaterThan(0)
      expect(new Set(statuses)).toEqual(new Set(['Blocked']))
    })
  })

  it('reads filters from a bookmarked URL and loads more pages', async () => {
    const user = userEvent.setup()
    renderApp('/queries?client=192.168.1.20')
    expect(await screen.findByLabelText('Client')).toHaveValue('192.168.1.20')
    await screen.findByText('100 shown')
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText(/^(1\d\d|2\d\d) shown$/)).toBeInTheDocument()
  })
})

describe('other pages', () => {
  it('shows list health', async () => {
    renderApp('/lists')
    const table = await screen.findByRole('table', { name: 'List subscriptions' })
    expect(within(table).getByText('HTTP 503 from lists.example.org')).toBeInTheDocument()
    expect(within(table).getAllByText('Healthy').length).toBeGreaterThan(0)
  })

  it('translates known diagnostic codes', async () => {
    renderApp('/diagnostics')
    expect(
      await screen.findByRole('heading', { name: 'Power supply too weak' }),
    ).toBeInTheDocument()
  })

  it('shows both update slots', async () => {
    renderApp('/updates')
    expect(await screen.findByText('Slot B')).toBeInTheDocument()
    expect(screen.getByText('Ready as fallback')).toBeInTheDocument()
  })

  it('shows the AGPL notices on the about page', async () => {
    renderApp('/about')
    expect(await screen.findByText(/GNU Affero General Public License/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /License text/ })).toBeInTheDocument()
  })

  it('shows a not-found page for unknown addresses', async () => {
    renderApp('/no-such-page')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })
})

describe('Finnish', () => {
  it('renders the shell and dashboard in Finnish', async () => {
    renderApp('/', { locale: 'fi' })
    expect(
      await screen.findByRole('heading', { name: 'Koontinäyttö', level: 1 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Kyselyloki' })).toBeInTheDocument()
    expect(await screen.findByText('Esto päällä')).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('fi')
  })
})
