# ruddi-webui

The web admin interface of **RuDDI OS**, a DNS filtering, DHCP and IPAM appliance OS
for Raspberry Pi. It is a static single-page app that the device's `apid` serves
alongside its REST API.

RuDDI OS for Raspberry Pi. Raspberry Pi is a trademark of Raspberry Pi Ltd.

## Stack

| Area         | Choice                                                                      |
| ------------ | --------------------------------------------------------------------------- |
| UI           | React 19, TypeScript (strict), Vite, CSS modules with design tokens         |
| Routing      | TanStack Router, file-based, typed search params (filters live in the URL)  |
| Server state | TanStack Query (polling, infinite query log, mutations)                     |
| Tables       | TanStack Table v9 behind our own `DataTable`                                |
| API client   | Typed from `openapi/openapi.json` with openapi-typescript and openapi-fetch |
| Text         | English and Finnish, typed catalogs, `Intl` for numbers and dates           |
| Tests        | Vitest, Testing Library, axe-core                                           |

No component library, chart library or web fonts: the initial load is about 120 KB
gzipped against a 300 KB budget, and everything works offline from the device.

## Getting started

```sh
corepack enable
pnpm install
pnpm dev
```

`pnpm dev` answers `/api/v1` with a mock (`src/mock`) that follows the same rules
as the real API: session cookie, CSRF token, read-only role, rate-limited sign-in.
Sign in with any username and password; `viewer` gets the read-only role. Set
`RUDDI_API_URL=https://<device>` to proxy to a real device instead, and
`RUDDI_MOCK_BUILD=rpi1` to see the `lite` profile.

## Scripts

| Command                                      | What it does                                                                |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm dev`                                   | Dev server with the mock API                                                |
| `pnpm build`                                 | Type check, production build to `dist/`, gzip and brotli copies             |
| `pnpm build:demo`                            | Static demo to `dist-demo/` that runs the mock in the browser               |
| `pnpm test`                                  | Unit and whole-app tests                                                    |
| `pnpm lint`, `pnpm typecheck`, `pnpm format` | Code checks                                                                 |
| `pnpm api:gen`                               | Regenerate `src/api/schema.gen.ts` and the hash from `openapi/openapi.json` |
| `pnpm api:check`                             | CI: fail if the contract and generated client disagree                      |
| `pnpm size`                                  | Fail if the initial load exceeds 300 KB gzipped                             |
| `pnpm package`                               | `release/ruddi-webui-<version>.tar.gz` plus SHA-256, for ruddi-os           |
| `pnpm ci`                                    | Everything CI runs                                                          |

## Layout

```
openapi/          pinned openapi.json and its SHA-256 (from ruddi-core)
scripts/          API generation, pre-compression, size budget, packaging
src/api/          generated types, client, query options and mutations
src/components/   app shell, DataTable, chart, controls, UI primitives
src/i18n/         en.ts (source of truth), fi.ts, Intl formatters
src/mock/         mock API for dev, demo and tests (never in production builds)
src/pages/        page components
src/routes/       TanStack Router file routes (thin; they point at pages)
src/styles/       design tokens (RuDDI palette, light and dark) and base CSS
```

## The API contract

`openapi/openapi.json` comes from `ruddi-core`, which generates it from its Rust
types. To take a new version, copy `openapi/openapi.json` from there and run
`pnpm api:gen`. CI fails if the UI no longer type-checks against it.

## Licence

GNU Affero General Public License v3.0 or later. See [LICENSE](LICENSE). The About
page in the UI shows the licence notice and links to the source, as the AGPL asks.
Set the source URL with `RUDDI_SOURCE_URL` at build time (CI does this) or the
`repository` field in `package.json`.
