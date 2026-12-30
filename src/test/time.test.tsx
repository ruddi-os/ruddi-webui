// SPDX-License-Identifier: AGPL-3.0-or-later
// The Time page: the clock and its state, the time zone, the time servers, and
// setting the clock by hand while no server answers.
import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { keys } from '../api/queries.ts'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const START = Date.parse('2026-12-28T12:00:00Z')
type Mock = NonNullable<Parameters<typeof renderApp>[1]>['mock']

function renderTime(mock: Mock = {}) {
  let at = START
  const app = renderApp('/time', { mock: { signedIn: true, now: () => at, ...mock } })
  return {
    ...app,
    later: async (ms: number) => {
      at += ms
      await app.queryClient.invalidateQueries({ queryKey: keys.time })
    },
  }
}

const card = (name: string) => screen.getByRole('region', { name })
const lastBody = async (requests: Request[], method: string, path: string) =>
  (await requests
    .filter((r) => r.method === method && r.url.endsWith(path))
    .at(-1)
    ?.json()) as unknown

describe('Time', () => {
  it('shows the clock, its zone and the servers', async () => {
    const { container } = renderTime()
    const clock = await screen.findByRole('region', { name: 'Clock' })
    expect(within(clock).getByText('In time')).toBeInTheDocument()
    expect(within(clock).getByText('Europe/Helsinki')).toBeInTheDocument()
    // 12:00 UTC is 14:00 in Helsinki.
    expect(within(clock).getByText(/2:00:0\d\sPM/)).toBeInTheDocument()
    const servers = card('Time servers')
    expect(within(servers).getByText('Default')).toBeInTheDocument()
    expect(within(servers).getAllByText('Answers')).toHaveLength(3)
    expect(screen.queryByRole('region', { name: 'Set the clock by hand' })).not.toBeInTheDocument()
    await expectNoAxeViolations(container)
  })

  it('changes the time zone', async () => {
    const user = userEvent.setup()
    const { requests } = renderTime()
    await user.click(await screen.findByRole('button', { name: 'Change the time zone' }))
    const form = screen.getByRole('form', { name: 'Change the time zone' })
    await user.selectOptions(await within(form).findByLabelText('Time zone'), 'UTC')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    const clock = await screen.findByRole('region', { name: 'Clock' })
    expect(within(clock).getByText('UTC')).toBeInTheDocument()
    expect(within(clock).getByText(/12:00:0\d\sPM/)).toBeInTheDocument()
    expect(await lastBody(requests, 'PATCH', '/time')).toEqual({ timeZone: 'UTC' })
  })

  it('sets the clock by hand when no server answers', async () => {
    const user = userEvent.setup()
    const { requests, later, container } = renderTime()
    await user.click(await screen.findByRole('button', { name: 'Change the time servers' }))
    let form = screen.getByRole('form', { name: 'Change the time servers' })
    const field = within(form).getByLabelText('Servers')
    await user.clear(field)
    await user.type(field, 'localclock')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(
      await within(form).findByText('"localclock" is not an address or a name.'),
    ).toBeInTheDocument()

    await user.clear(field)
    await user.type(field, 'ntp.example.invalid, 192.0.2.123')
    await user.click(within(form).getByRole('checkbox', { name: /Other devices may ask/ }))
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(
      await screen.findByText('The time service is starting again with the new servers.'),
    ).toBeInTheDocument()
    expect(await lastBody(requests, 'PATCH', '/time')).toEqual({
      servers: ['ntp.example.invalid', '192.0.2.123'],
      serveLan: true,
    })

    await later(5000)
    const servers = card('Time servers')
    expect(await within(servers).findAllByText('No answer')).toHaveLength(2)
    expect(within(servers).queryByText('Default')).not.toBeInTheDocument()
    expect(within(card('Clock')).getByText('Not confirmed')).toBeInTheDocument()
    const set = card('Set the clock by hand')
    await expectNoAxeViolations(container)

    await user.click(within(set).getByRole('button', { name: 'Use this computer’s time' }))
    await screen.findByText('Not confirmed')
    expect(await lastBody(requests, 'POST', '/time/set')).toHaveProperty('time')

    // Back to servers that answer: the hand-set clock is no longer needed.
    await user.click(screen.getByRole('button', { name: 'Change the time servers' }))
    form = screen.getByRole('form', { name: 'Change the time servers' })
    await user.clear(within(form).getByLabelText('Servers'))
    await user.type(within(form).getByLabelText('Servers'), 'time.cloudflare.com')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await later(5000)
    expect(await within(card('Clock')).findByText('In time')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Set the clock by hand' })).not.toBeInTheDocument()
  })

  it('checks the time typed by hand', async () => {
    const user = userEvent.setup()
    const { requests } = renderTime({ clockUnsynced: true })
    expect(await screen.findByText('Not set')).toBeInTheDocument()
    const set = card('Set the clock by hand')
    await user.clear(within(set).getByLabelText('Date and time'))
    await user.click(within(set).getByRole('button', { name: 'Set the clock' }))
    expect(within(set).getByText('Give a date and a time.')).toBeInTheDocument()
    expect(requests.some((r) => r.url.endsWith('/time/set'))).toBe(false)

    // Typing goes through invalid values that the input drops, so set it at once.
    fireEvent.change(within(set).getByLabelText('Date and time'), {
      target: { value: '2026-12-28T14:05:00' },
    })
    await user.click(within(set).getByRole('button', { name: 'Set the clock' }))
    expect(await screen.findByText('Not confirmed')).toBeInTheDocument()
    const sent = (await lastBody(requests, 'POST', '/time/set')) as { time: string }
    expect(new Date(sent.time).getTime()).toBe(new Date('2026-12-28T14:05:00').getTime())
  })

  it('shows a read-only role the clock but no controls', async () => {
    renderTime({ signedIn: false, signedInAs: 'viewer', clockUnsynced: true })
    expect(await screen.findByText('Not set')).toBeInTheDocument()
    expect(screen.getByText('Your role can view this page but not change it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Change/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Set the clock by hand' })).not.toBeInTheDocument()
  })
})
