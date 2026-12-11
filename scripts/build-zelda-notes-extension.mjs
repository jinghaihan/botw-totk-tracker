import { Buffer } from 'node:buffer'
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { deflateRawSync } from 'node:zlib'
import CRC32 from 'crc-32'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '..')
const directory = resolve(root, '.local/zelda-notes-extension')
const project = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
let config = {}
try {
  config = JSON.parse(await readFile(resolve(root, '.local/zelda-notes-extension.config.json'), 'utf8'))
}
catch (error) {
  if (error.code !== 'ENOENT')
    throw error
}
// This project's registered public ID is not a client secret.
const clientId = process.env.NXAPI_AUTH_CLIENT_ID ?? config.nxapiClientId ?? 'o3YQiUELsBj4-GkPLJPU5g'
if (typeof clientId !== 'string' || (clientId && !/^[\w-]{8,100}$/.test(clientId)))
  throw new Error('Expected a registered public nxapi-auth client ID.')

await rm(directory, { recursive: true, force: true })
await mkdir(directory, { recursive: true })
await build({
  absWorkingDir: root,
  entryPoints: { background: 'extensions/zelda-notes/background.ts', content: 'extensions/zelda-notes/content.ts' },
  outdir: directory,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'chrome120',
  minify: true,
  define: { __NXAPI_CLIENT_ID__: JSON.stringify(clientId), __PROJECT_VERSION__: JSON.stringify(project.version) },
})
await writeFile(resolve(directory, 'manifest.json'), await readFile(resolve(root, 'extensions/zelda-notes/manifest.json')))
const manifest = JSON.parse(await readFile(resolve(directory, 'manifest.json'), 'utf8'))
const icons = [...new Set(Object.values(manifest.icons ?? {}))]
for (const icon of icons) {
  await mkdir(dirname(resolve(directory, icon)), { recursive: true })
  await copyFile(resolve(root, 'extensions/zelda-notes', icon), resolve(directory, icon))
}
const files = ['manifest.json', 'background.js', 'content.js', ...icons]

// Portable ZIP creation without depending on a system zip executable.
const locals = []
const central = []
let offset = 0
for (const name of files) {
  const filename = Buffer.from(name)
  const data = await readFile(resolve(directory, name))
  const compressed = deflateRawSync(data)
  const crc = CRC32.buf(data) >>> 0
  const header = Buffer.alloc(30)
  header.writeUInt32LE(0x04034B50)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(8, 8)
  header.writeUInt32LE(crc, 14)
  header.writeUInt32LE(compressed.length, 18)
  header.writeUInt32LE(data.length, 22)
  header.writeUInt16LE(filename.length, 26)
  locals.push(header, filename, compressed)
  const entry = Buffer.alloc(46)
  entry.writeUInt32LE(0x02014B50)
  entry.writeUInt16LE(20, 4)
  header.copy(entry, 6, 4, 28)
  entry.writeUInt32LE(offset, 42)
  central.push(entry, filename)
  offset += header.length + filename.length + compressed.length
}
const index = Buffer.concat(central)
const end = Buffer.alloc(22)
end.writeUInt32LE(0x06054B50)
end.writeUInt16LE(files.length, 8)
end.writeUInt16LE(files.length, 10)
end.writeUInt32LE(index.length, 12)
end.writeUInt32LE(offset, 16)
const archive = resolve(root, '.local/zelda-notes-extension.zip')
await writeFile(archive, Buffer.concat([...locals, index, end]))
const downloads = resolve(root, 'public/downloads')
await mkdir(downloads, { recursive: true })
await copyFile(archive, resolve(downloads, 'zelda-notes-extension.zip'))
console.info(JSON.stringify({ directory, archive, authenticationConfigured: !!clientId }))
if (!clientId)
  console.warn('Nintendo login needs this project’s registered public nxapi-auth client ID. Set NXAPI_AUTH_CLIENT_ID or .local/zelda-notes-extension.config.json, then rebuild. No credentials are bundled.')
