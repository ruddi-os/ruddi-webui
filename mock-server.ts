// SPDX-License-Identifier: AGPL-3.0-or-later
// Vite dev-server plugin that answers /api/v1/* with the mock in src/mock.
// Only used by `pnpm dev`; it never runs on the device.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { createMockApi } from './src/mock/handler.ts'

export function mockApi(): Plugin {
  return {
    name: 'ruddi-mock-api',
    apply: 'serve',
    configureServer(server) {
      const api = createMockApi({
        latencyMs: 150,
        build: process.env.RUDDI_MOCK_BUILD === 'rpi1' ? 'rpi1' : 'rpi3-5',
      })
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) {
          next()
          return
        }
        handle(api.handle, req, res).catch((error: unknown) => {
          server.config.logger.error(`mock API: ${String(error)}`)
          res.statusCode = 500
          res.end()
        })
      })
      server.config.logger.info('  ➜  Mock API: /api/v1 (set RUDDI_API_URL to use a device)')
    },
  }
}

async function handle(
  answer: (request: Request) => Promise<Response | null>,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(key, value)
  }
  const method = req.method ?? 'GET'
  const request = new Request(new URL(req.url ?? '/', 'http://localhost'), {
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks),
  })
  const response = (await answer(request)) ?? new Response(null, { status: 404 })
  res.statusCode = response.status
  response.headers.forEach((value, key) => {
    res.setHeader(key, value)
  })
  res.end(Buffer.from(await response.arrayBuffer()))
}
