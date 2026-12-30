# Security policy

RuDDI OS runs on people's home and office networks, so security reports get
priority over everything else.

## Reporting a vulnerability

Please don't open a public issue. Report it privately by email to the security
contact listed on the RuDDI OS organisation page,
<https://codeberg.org/RuDDI-OS>. Include what you found, how to reproduce it and
which version you tested. We aim to answer within 7 days.

## How this repository limits risk

The web UI is a static single-page app. It has no server code of its own: the
device's `apid` serves the files and the API.

- **No secrets in the browser.** The session is an `HttpOnly`, `SameSite=Strict`
  cookie that scripts can't read. A CSRF token, kept in memory only, goes on every
  state-changing request. `localStorage` holds only the theme and language.
- **Strict CSP friendly.** No inline scripts or styles in the built HTML, no
  `data:` URLs (`assetsInlineLimit: 0`), no web fonts or CDNs. The device can
  serve `default-src 'self'`. Rendering raw HTML (`dangerouslySetInnerHTML`) is
  blocked by a lint rule; API text is always rendered as text.
- **Two-step sign-in.** The password is checked first and then dropped from
  memory. Accounts with two-factor sign-in on get a single-use challenge (5
  minutes, 5 wrong codes) and enter the app code, or a single-use recovery code,
  on a separate screen; no session exists until the code is right.
- **Safe redirects.** The sign-in page only redirects to same-origin paths
  (`src/lib/redirect.ts`, with tests).
- **Typed API contract.** Requests and responses are typed from the pinned
  `openapi/openapi.json`, checked by SHA-256 in CI.
- **Supply chain.** npm is isolated in this repository; the OS image takes only the
  built tarball, pinned by hash. pnpm installs from a locked lockfile, ignores
  package versions younger than 7 days (`minimumReleaseAge`) and runs no install
  scripts. CI runs `pnpm audit`.
- **The mock API is never shipped.** Production builds contain no mock code; the
  demo build is separate (`pnpm build:demo`).

## Supported versions

Until the first stable release, only the latest commit on `main` is supported.
