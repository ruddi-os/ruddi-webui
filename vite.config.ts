// SPDX-License-Identifier: AGPL-3.0-or-later
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import { mockApi } from './mock-server.ts'
import pkg from './package.json' with { type: 'json' }

// `pnpm dev` serves a mocked API (src/mock) unless RUDDI_API_URL points at a real
// device, for example RUDDI_API_URL=https://ruddi.local pnpm dev
const deviceUrl = process.env.RUDDI_API_URL

// The About page links to the source code, as the AGPL asks. Release builds set this
// to the tag's URL; otherwise package.json "repository" is used.
const repository = (pkg as { repository?: { url?: string } }).repository?.url ?? ''
const sourceUrl =
  process.env.RUDDI_SOURCE_URL ?? repository.replace(/^git\+/, '').replace(/\.git$/, '')

export default defineConfig(({ mode }) => ({
  // The demo build runs from any folder on a static host, so it uses relative paths.
  base: mode === 'demo' ? './' : '/',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __SOURCE_URL__: JSON.stringify(sourceUrl),
  },
  plugins: [
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      routesDirectory: 'src/routes',
      generatedRouteTree: 'src/routeTree.gen.ts',
      routeFileIgnorePattern: '\\.test\\.',
    }),
    react(),
    mode === 'development' && !deviceUrl ? mockApi() : null,
  ],
  server: {
    proxy: deviceUrl
      ? {
          // Devices use a self-signed certificate until ACME support lands.
          '/api': { target: deviceUrl, changeOrigin: true, secure: false },
        }
      : undefined,
  },
  build: {
    target: 'es2022',
    manifest: true,
    sourcemap: false,
    // Never inline assets as data: URLs, so the device can serve a strict CSP
    // (img-src 'self').
    assetsInlineLimit: 0,
    reportCompressedSize: false,
    rolldownOptions: {
      output: {
        // LICENSE has no extension; give it .txt so it is served as text.
        assetFileNames: (asset) =>
          asset.names.includes('LICENSE')
            ? 'assets/LICENSE-[hash].txt'
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
}))
