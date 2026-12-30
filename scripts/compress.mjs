// SPDX-License-Identifier: AGPL-3.0-or-later
// Writes .gz and .br next to every compressible file in the build output, so the
// device serves pre-compressed files and a Pi 1 never compresses on the fly.
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const dir = process.argv[2] ?? 'dist'
const COMPRESSIBLE = /\.(?:html|js|mjs|css|svg|json|webmanifest|txt|ico|map)$/
const MIN_BYTES = 512

async function* files(root) {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) yield* files(path)
    else yield path
  }
}

let count = 0
for await (const path of files(dir)) {
  if (!COMPRESSIBLE.test(path) || (await stat(path)).size < MIN_BYTES) continue
  const data = await readFile(path)
  await writeFile(`${path}.gz`, gzipSync(data, { level: 9 }))
  await writeFile(
    `${path}.br`,
    brotliCompressSync(data, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
      },
    }),
  )
  count += 1
}
console.log(`Pre-compressed ${count} files in ${dir}/ (gzip and brotli)`)
