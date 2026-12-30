# Contributing to ruddi-webui

Thanks for helping. A few rules keep the UI small, accessible and safe.

## Setup

You need Node.js 22.12 or newer and pnpm (enable it with `corepack enable`).

```sh
pnpm install
pnpm dev          # http://localhost:5173 with the mock API
```

Sign in to the mock with any username and password. The username `viewer` gets the
read-only role. To use a real device instead of the mock:

```sh
RUDDI_API_URL=https://ruddi.local pnpm dev
```

## Before you send a change

`pnpm ci` runs everything CI runs: API check, formatting, lint, type check, tests,
build and the bundle-size budget.

## Rules

- **Text goes through i18n.** Add every string to `src/i18n/en.ts` and
  `src/i18n/fi.ts`. The type checker refuses a Finnish catalog with a missing key.
- **Accessibility is part of done.** Use real buttons, links, labels and headings.
  Status needs an icon or text as well as colour. The app tests run axe.
- **Server state lives in TanStack Query**, defined in `src/api/queries.ts`. Don't
  copy query data into component state.
- **Tables go through `DataTable`**, never TanStack Table directly, so the library
  can be swapped without touching pages.
- **No new runtime dependency** without discussing its size and supply-chain cost
  first. The initial load must stay under 300 KB gzipped (`pnpm size`).
- **API changes start in ruddi-core.** The contract in `openapi/` is generated
  there. Update it with the new file, then `pnpm api:gen`.

## Licence

By contributing you agree that your work is released under the GNU Affero General
Public License, version 3 or later, like the rest of this repository.
