// SPDX-License-Identifier: AGPL-3.0-or-later
// The file for support: only admins can make it, the page counts the seconds
// while the device works, and says the logs can name devices.
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectNoAxeViolations } from './axe.ts'
import { renderApp } from './render.tsx'

const now = () => Date.parse('2026-12-28T12:00:00Z')

describe('File for support', () => {
  const blobs: Blob[] = []
  beforeEach(() => {
    blobs.length = 0
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob)
      return 'blob:support'
    })
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('makes the file and says what is in it', async () => {
    const user = userEvent.setup()
    const { container } = renderApp('/diagnostics', {
      mock: { signedIn: true, now, bundleMs: 1500 },
    })
    const card = await screen.findByRole('region', { name: 'File for support' })
    expect(
      within(card).getByText(/can still hold the addresses and names of devices/),
    ).toBeInTheDocument()
    await expectNoAxeViolations(container)

    await user.click(within(card).getByRole('button', { name: 'Make the file' }))
    expect(within(card).getByRole('button', { name: 'Make the file' })).toBeDisabled()
    expect(within(card).getByRole('status')).toHaveTextContent(
      /Making the file… \d+ s\. This can take up to two minutes\./,
    )
    expect(
      await within(card).findByText(
        'Saved as ruddi-support-ruddi-2026-12-28.txt.',
        {},
        { timeout: 4000 },
      ),
    ).toBeInTheDocument()
    const text = (await blobs[0]?.text()) ?? ''
    expect(text).toContain('RuDDI file for support')
    expect(text).toContain('[system]\nhostname = "ruddi"')
    expect(text).not.toMatch(/password\s*=/)
  })

  it('is not offered to the read-only role', async () => {
    renderApp('/diagnostics', { mock: { signedInAs: 'viewer', now } })
    await screen.findByRole('heading', { level: 1, name: 'Diagnostics' })
    await screen.findAllByRole('listitem')
    expect(screen.queryByRole('region', { name: 'File for support' })).not.toBeInTheDocument()
  })
})
