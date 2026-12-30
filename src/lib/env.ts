// SPDX-License-Identifier: AGPL-3.0-or-later
/** True in the static demo build (`pnpm build:demo`), which answers the API in the browser. */
export const isDemo = import.meta.env.MODE === 'demo'

/** Version of this UI, from package.json at build time. */
export const appVersion = __APP_VERSION__

/** Where the source code of this exact UI can be downloaded (AGPL section 13). */
export const sourceUrl = __SOURCE_URL__
