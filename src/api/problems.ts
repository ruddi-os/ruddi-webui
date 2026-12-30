// SPDX-License-Identifier: AGPL-3.0-or-later
// Problem type URIs (RFC 9457) that the UI acts on. Kept apart from client.ts so the
// mock API, which also runs in Node, can import them.

/** The two-factor challenge expired, was used, or had too many wrong codes. */
export const LOGIN_CHALLENGE_EXPIRED = '/problems/login-challenge-expired'

/** An app code failed while the device clock is not set; a recovery code still works. */
export const CLOCK_UNSYNCED = '/problems/clock-unsynced'
