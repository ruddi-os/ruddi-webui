// SPDX-License-Identifier: AGPL-3.0-or-later
// Updates in the mock: a check and an install take some seconds and end by themselves.
import type { Diagnostic, UpdateMode, UpdateStatus } from '../api/types.ts'
import { makeUpdates } from './data.ts'

const CHECK_MS = 1500
const INSTALL_MS = 6000
const REBOOT_MS = 3000
const VERIFY_MS = 3000

export function createUpdates(now: () => number, mode: UpdateMode) {
  const status: UpdateStatus = { ...makeUpdates(now()), mode }
  let job: { kind: 'check' | 'install'; startedAt: number } | null = null

  /** Brings the state up to the current time. */
  function current(): UpdateStatus {
    if (!job) return status
    const passed = now() - job.startedAt
    if (job.kind === 'check') {
      if (passed < CHECK_MS) return { ...status, phase: 'checking' }
      status.lastCheck = new Date(job.startedAt + CHECK_MS).toISOString()
      job = null
      return status
    }
    if (passed < INSTALL_MS) {
      const percent = Math.floor((passed / INSTALL_MS) * 100)
      return { ...status, phase: 'installing', percent }
    }
    if (passed < INSTALL_MS + REBOOT_MS) return { ...status, phase: 'rebooting' }
    const { available, current: old, other } = status
    if (available) {
      status.current = { slot: other.slot, version: available.version }
      status.other = { ...old, bootable: true }
      status.available = null
    }
    if (passed < INSTALL_MS + REBOOT_MS + VERIFY_MS) return { ...status, phase: 'verifying' }
    status.history = [
      {
        version: status.current.version,
        fromVersion: status.other.version ?? '',
        installedAt: new Date(job.startedAt).toISOString(),
        result: 'committed',
        reason: null,
      },
      ...status.history,
    ]
    job = null
    return status
  }

  return {
    current,
    setMode(next: UpdateMode) {
      status.mode = next
      status.nextCheck = next === 'off' ? null : new Date(now() + 14 * 3_600_000).toISOString()
    },
    /** False when another job runs. */
    start(kind: 'check' | 'install'): boolean {
      if (current().phase !== 'idle') return false
      job = { kind, startedAt: now() }
      return true
    },
    /** The device mentions a new version only when it does not install it by itself. */
    diagnostics(): Diagnostic[] {
      const { available, lastCheck } = current()
      if (!available || status.mode === 'install') return []
      return [
        {
          id: 'diag-update',
          code: 'update_available',
          severity: 'info',
          message: `Release ${available.version} can be installed.`,
          since: lastCheck ?? new Date(now()).toISOString(),
        },
      ]
    },
  }
}
