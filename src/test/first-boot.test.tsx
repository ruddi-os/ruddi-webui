// SPDX-License-Identifier: AGPL-3.0-or-later
// First-boot setup: setup code, admin account, two-factor sign-in, recovery codes.
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { DEMO_SETUP_CODE } from '../lib/demo.ts'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const fresh = { mock: { unclaimed: true } }

describe('first-boot setup', () => {
  it('sends every address of a new device to the setup page', async () => {
    const { router } = renderApp('/lists', fresh)
    await screen.findByRole('heading', { name: 'Create the admin account' })
    expect(router.state.location.pathname).toBe('/setup')
  })

  it('sends the sign-in page of a new device to setup too', async () => {
    const { router } = renderApp('/login', fresh)
    await screen.findByRole('heading', { name: 'Create the admin account' })
    expect(router.state.location.pathname).toBe('/setup')
  })

  it('leaves the setup page once the device has an admin', async () => {
    const { router } = renderApp('/setup', { mock: {} })
    await screen.findByRole('heading', { name: 'Sign in' })
    expect(router.state.location.pathname).toBe('/login')
  })

  it('checks the form before sending it', async () => {
    const user = userEvent.setup()
    const { requests } = renderApp('/setup', fresh)
    await screen.findByRole('heading', { name: 'Create the admin account' })

    await user.type(screen.getByLabelText('Setup code'), DEMO_SETUP_CODE)
    await user.clear(screen.getByLabelText('Username'))
    await user.type(screen.getByLabelText('Username'), 'Admin')
    await user.type(screen.getByLabelText('Password'), 'short')
    await user.type(screen.getByLabelText('Password again'), 'other')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(screen.getByLabelText('Username')).toHaveAccessibleDescription(
      expect.stringContaining('Use lowercase letters') as string,
    )
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Password again')).toHaveAccessibleDescription(
      'The passwords don’t match.',
    )
    expect(requests.some((r) => r.url.endsWith('/setup/claim'))).toBe(false)
  })

  it('says when the setup code is wrong', async () => {
    const user = userEvent.setup()
    renderApp('/setup', fresh)
    await screen.findByRole('heading', { name: 'Create the admin account' })

    await user.type(screen.getByLabelText('Setup code'), 'AAAA-BBBB-CCCC')
    await user.type(screen.getByLabelText('Password'), 'correct horse battery')
    await user.type(screen.getByLabelText('Password again'), 'correct horse battery')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText(/Wrong setup code/)).toBeInTheDocument()
    expect(screen.getByLabelText('Setup code')).toHaveAttribute('aria-invalid', 'true')
  })

  it('creates the admin, turns on two-factor sign-in and shows the recovery codes', async () => {
    const user = userEvent.setup()
    const { router, container } = renderApp('/setup', fresh)
    await screen.findByRole('heading', { name: 'Create the admin account' })
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    // Case, spaces and hyphens in the code don't matter.
    await user.type(screen.getByLabelText('Setup code'), '7kq4 m2xp 9hda')
    await user.type(screen.getByLabelText('Password'), 'correct horse battery')
    await user.type(screen.getByLabelText('Password again'), 'correct horse battery')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    await screen.findByRole('heading', { name: 'Turn on two-factor sign-in' })
    expect(screen.getByRole('heading', { name: 'Turn on two-factor sign-in' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Set it up now' }))

    expect(
      await screen.findByRole('img', { name: 'QR code for your authenticator app' }),
    ).toBeInTheDocument()
    expect(screen.getByText('JBSW Y3DP EHPK 3PXP JBSW Y3DP')).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.type(screen.getByLabelText('Code from the app'), '000000')
    await user.click(screen.getByRole('button', { name: 'Turn on' }))
    expect(await screen.findByText(/Wrong code/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Code from the app'), '123456')
    await user.click(screen.getByRole('button', { name: 'Turn on' }))

    await screen.findByRole('heading', { name: 'Save your recovery codes' })
    const codes = screen.getByRole('list', { name: 'Recovery codes' })
    expect(codes.querySelectorAll('li')).toHaveLength(10)
    await expectNoAxeViolations(container)

    const next = screen.getByRole('button', { name: 'Continue' })
    expect(next).toBeDisabled()
    await user.click(screen.getByLabelText('I’ve saved these codes'))
    await user.click(next)

    await screen.findByRole('heading', { name: 'Point your network at RuDDI' })
    expect(screen.getByText('192.168.1.2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Go to the dashboard' }))

    await screen.findByRole('heading', { name: 'Dashboard', level: 1 })
    expect(router.state.location.pathname).toBe('/')
  })

  it('can skip two-factor sign-in', async () => {
    const user = userEvent.setup()
    renderApp('/setup', fresh)
    await screen.findByRole('heading', { name: 'Create the admin account' })

    await user.type(screen.getByLabelText('Setup code'), DEMO_SETUP_CODE)
    await user.type(screen.getByLabelText('Password'), 'correct horse battery')
    await user.type(screen.getByLabelText('Password again'), 'correct horse battery')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    await screen.findByRole('heading', { name: 'Turn on two-factor sign-in' })
    await user.click(screen.getByRole('button', { name: 'Skip for now' }))
    await screen.findByRole('heading', { name: 'Point your network at RuDDI' })
    expect(screen.getByText('Step 4 of 4')).toBeInTheDocument()
  })
})
