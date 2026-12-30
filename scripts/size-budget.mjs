// SPDX-License-Identifier: AGPL-3.0-or-later
// Fails if the initial load (index.html, the entry chunk, its static imports and CSS)
// is bigger than the budget, gzipped. Route chunks loaded later don't count.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const BUDGET_BYTES = 300 * 1024
const dir = process.argv[2] ?? 'dist'
const manifest = JSON.parse(await readFile(join(dir, '.vite', 'manifest.json'), 'utf8'))

const entry = Object.values(manifest).find((chunk) => chunk.isEntry)
if (!entry) throw new Error('No entry chunk in the Vite manifest')

const files = new Set(['index.html'])
const visit = (chunk) => {
  if (files.has(chunk.file)) return
  files.add(chunk.file)
  for (const css of chunk.css ?? []) files.add(css)
  for (const key of chunk.imports ?? []) visit(manifest[key])
}
visit(entry)

let total = 0
const rows = []
for (const file of files) {
  const size = gzipSync(await readFile(join(dir, file)), { level: 9 }).length
  total += size
  rows.push([file, size])
}
rows.sort((a, b) => b[1] - a[1])
for (const [file, size] of rows) console.log(`${(size / 1024).toFixed(1).padStart(8)} KB  ${file}`)
const verdict = total <= BUDGET_BYTES ? '✓' : '✗'
console.log(
  `${verdict} Initial load ${(total / 1024).toFixed(1)} KB gzipped (budget ${BUDGET_BYTES / 1024} KB)`,
)
if (total > BUDGET_BYTES) process.exit(1)
