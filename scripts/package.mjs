// SPDX-License-Identifier: AGPL-3.0-or-later
// Packs dist/ into release/ruddi-webui-<version>.tar.gz plus a SHA-256 file, the
// artifact ruddi-os pins by hash (plan section 9.4). The files sit at the top level
// (index.html, assets/...), with the .gz and .br copies that apid serves when present;
// ruddi-os unpacks them into /usr/share/ruddi/ui. The tarball is reproducible: sorted
// entries, fixed mtime, owner and mode, and gzip without a name or time.
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'

const pkg = JSON.parse(await readFile('package.json', 'utf8'))
const dir = 'dist'
const name = `ruddi-webui-${pkg.version}`
// SOURCE_DATE_EPOCH keeps builds reproducible; default to 2026-01-01.
const mtime = Number(process.env.SOURCE_DATE_EPOCH ?? 1767225600)

async function list(root) {
  const out = []
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) out.push(...(await list(path)))
    else out.push(path)
  }
  return out
}

function header(path, size) {
  const block = Buffer.alloc(512)
  const write = (value, offset, length) => block.write(value, offset, length, 'utf8')
  const octal = (value, length) => value.toString(8).padStart(length - 1, '0') + '\0'
  if (Buffer.byteLength(path) > 100) throw new Error(`Path too long for tar: ${path}`)
  write(path, 0, 100)
  write(octal(0o644, 8), 100, 8)
  write(octal(0, 8), 108, 8)
  write(octal(0, 8), 116, 8)
  write(octal(size, 12), 124, 12)
  write(octal(mtime, 12), 136, 12)
  write('        ', 148, 8)
  write('0', 156, 1)
  write('ustar\0', 257, 6)
  write('00', 263, 2)
  let sum = 0
  for (const byte of block) sum += byte
  write(octal(sum, 7), 148, 7)
  return block
}

const files = (await list(dir)).filter((f) => !f.includes(`${join(dir, '.vite')}`)).sort()
const parts = []
for (const file of files) {
  const data = await readFile(file)
  const path = relative(dir, file).split('\\').join('/')
  parts.push(header(path, (await stat(file)).size), data)
  const pad = (512 - (data.length % 512)) % 512
  if (pad) parts.push(Buffer.alloc(pad))
}
parts.push(Buffer.alloc(1024))
const tarball = gzipSync(Buffer.concat(parts), { level: 9 })
// gzip stores no mtime when given a Buffer, so the output depends only on content.
const digest = createHash('sha256').update(tarball).digest('hex')

await mkdir('release', { recursive: true })
await writeFile(join('release', `${name}.tar.gz`), tarball)
await writeFile(join('release', `${name}.tar.gz.sha256`), `${digest}  ${name}.tar.gz\n`)
console.log(`release/${name}.tar.gz  ${(tarball.length / 1024).toFixed(1)} KB  sha256 ${digest}`)
