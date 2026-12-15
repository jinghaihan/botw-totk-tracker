import type { ProgressBackup } from '@/storage/backup'
import type { BackupFolder } from '@/storage/file-backups'
import { mkdtemp, readdir, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadSnapshot, readBackupFile, restoreBackup } from '@/storage/backup'
import { latestName, readLatest, writeBackup } from '@/storage/file-backups'
import { db } from '@/storage/profiles'

const time = new Date(2026, 11, 15, 12).toISOString()

function snapshot(at = time, name = 'Master'): ProgressBackup {
  return {
    format: 'zelda-notes',
    version: 3,
    exportedAt: at,
    profiles: [{ id: 'p', name, game: 'botw', mode: 'master', updatedAt: time, snapshot: undefined }],
    annotations: [{ profileId: 'p', pointId: 'korok:R22', status: 'complete', updatedAt: time, completedAt: time, discovered: undefined }],
    views: [{ profileId: 'p', layer: 'surface', search: '', categories: null, status: 'incomplete', routePointId: 'korok:T34' }],
    imports: [],
  }
}

let root: string
let folder: BackupFolder
let permission: PermissionState
let failure: 'write' | 'close' | undefined
let writes: string[]

// Use real files in a fresh temporary directory, emulating the browser's commit-on-close stream.
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'zelda-notes-test-'))
  permission = 'granted'
  failure = undefined
  writes = []
  const directory = {
    queryPermission: async () => permission,
    async* keys() {
      yield* await readdir(root)
    },
    removeEntry: (name: string) => unlink(join(root, name)),
    async getFileHandle(name: string, options?: { create: boolean }) {
      const path = join(root, name)
      if (!options?.create && !(await readdir(root)).includes(name))
        throw new DOMException('Missing file', 'NotFoundError')
      return {
        getFile: async () => new File([new Uint8Array(await readFile(path))], name),
        async createWritable() {
          let staged: Blob
          return {
            async write(data: Blob) {
              if (failure === 'write')
                throw new DOMException('Disk full', 'QuotaExceededError')
              staged = data
            },
            async close() {
              if (failure === 'close')
                throw new DOMException('Failed to commit', 'AbortError')
              await writeFile(path, new Uint8Array(await staged.arrayBuffer()))
              writes.push(name)
            },
            async abort() {},
          }
        },
      }
    },
  }
  folder = { id: 'auto', label: 'test', directory: directory as unknown as FileSystemDirectoryHandle }
})
afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  await rm(root, { recursive: true, force: true })
})

describe('backup filenames', () => {
  it('names downloads by the local day of the click, even for an older emergency snapshot', () => {
    const link = { download: '', click: vi.fn() }
    vi.stubGlobal('document', { createElement: () => link })
    vi.useFakeTimers()
    const backup = snapshot()
    vi.setSystemTime(new Date(2026, 11, 15, 23, 59))
    downloadSnapshot(backup)
    expect(link.download).toBe('zelda-notes-2026-12-15.json')
    vi.setSystemTime(new Date(2026, 11, 16, 0, 7))
    downloadSnapshot(backup)
    expect(link.download).toBe('zelda-notes-2026-12-16.json')
    expect(backup.exportedAt).toBe(time)
    vi.runAllTimers()
  })

  it('uses the same local date for daily backups and checkpoints at New Year', async () => {
    const midnight = new Date(2027, 0, 1, 0, 0, 1)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(midnight)
    const backup = snapshot(midnight.toISOString())
    await writeBackup(folder, backup, 'auto')
    await writeBackup(folder, backup, 'checkpoint')
    expect(writes[0]).toBe('daily-2027-01-01.json')
    expect(writes[2]).toMatch(/^before-2027-01-01T00-00-01/)
  })
})

describe('folder backups', () => {
  it('updates one latest file and keeps the first snapshot for each local day', async () => {
    folder = await writeBackup(folder, snapshot(), 'auto')
    const later = new Date(2026, 11, 15, 13).toISOString()
    await writeBackup(folder, snapshot(later), 'auto')
    expect(writes).toEqual(['daily-2026-12-15.json', latestName])
    folder = await writeBackup(folder, snapshot(later, 'New'), 'auto')
    expect(writes).toEqual(['daily-2026-12-15.json', latestName, latestName])
    const previous = JSON.parse(await readFile(join(root, 'daily-2026-12-15.json'), 'utf8'))
    expect(previous.profiles[0].name).toBe('Master')
    const latest = await readLatest(folder.directory)
    const [id] = await restoreBackup(await readBackupFile(latest!.file))
    expect((await db.profiles.get(id!))?.name).toBe('New')
    expect((await db.views.get(id!))?.routePointId).toBe('korok:T34')
    expect((await db.annotations.get([id!, 'korok:R22']))?.status).toBe('complete')
  })

  it.each(['write', 'close'] as const)('retains the prior backup on %s failure', async (error) => {
    folder = await writeBackup(folder, snapshot(), 'auto')
    failure = error
    await expect(writeBackup(folder, snapshot(time, 'New'), 'auto')).rejects.toThrow()
    expect((await readLatest(folder.directory))?.digest).toBe(folder.digest)
  })

  it('rejects empty, corrupt, unapproved and externally modified replacements', async () => {
    const saved = await writeBackup(folder, snapshot(), 'auto')
    await expect(writeBackup(folder, snapshot(), 'auto')).rejects.toThrow('error.backup-conflict')
    await expect(writeBackup(saved, { ...snapshot(), profiles: [] }, 'auto')).rejects.toThrow('error.backup-empty')
    await expect(writeBackup(saved, { ...snapshot(), annotations: [] }, 'auto')).rejects.toThrow('error.backup-conflict')
    await expect(writeBackup(saved, { ...snapshot(), exportedAt: 'bad' }, 'auto')).rejects.toThrow()
    permission = 'denied'
    await expect(writeBackup(saved, snapshot(), 'checkpoint')).rejects.toThrow('error.backup-permission')
    permission = 'granted'
    expect((await readLatest(folder.directory))?.digest).toBe(saved.digest)
    await writeFile(join(root, latestName), JSON.stringify(snapshot(time, 'Other')))
    await expect(writeBackup(saved, snapshot(), 'resume')).rejects.toThrow('error.backup-conflict')
    await writeFile(join(root, latestName), '{broken')
    await expect(writeBackup(saved, snapshot(), 'auto')).rejects.toThrow('error.backup-invalid')
    expect(await readFile(join(root, latestName), 'utf8')).toBe('{broken')
  })

  it('keeps independent restore points and archives the existing file when explicitly reconnecting', async () => {
    folder = await writeBackup(folder, snapshot(), 'auto')
    await writeBackup(folder, snapshot(time, 'Checkpoint'), 'checkpoint')
    await writeBackup(folder, snapshot(time, 'New'), 'resume')
    const names = (await readdir(root)).filter(name => name.startsWith('before-'))
    const copies = await Promise.all(names.map(async name => JSON.parse(await readFile(join(root, name), 'utf8')).profiles[0].name))
    expect(copies.sort()).toEqual(['Checkpoint', 'Master'])
  })

  it('prunes only recognized old daily backups after a successful commit', async () => {
    for (const date of [15, 16]) {
      const old = snapshot(new Date(2026, 10, date, 12).toISOString())
      await writeFile(join(root, `daily-2026-11-${date}.json`), JSON.stringify(old))
    }
    await writeFile(join(root, 'daily-2026-11-01.json'), '{}')
    await writeFile(join(root, 'manual.json'), 'personal')
    await writeBackup(folder, snapshot(), 'auto')
    expect((await readdir(root)).sort()).toEqual(['daily-2026-11-01.json', 'daily-2026-11-16.json', 'daily-2026-12-15.json', latestName, 'manual.json'])
  })
})
