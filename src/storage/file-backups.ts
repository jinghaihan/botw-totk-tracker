import type { ProgressBackup } from './backup'
import { AppError } from '@/domain/errors'
import { backupSchema, localBackupDate, readBackupFile } from './backup'

export interface BackupFolder {
  id: 'auto'
  label: string
  directory: FileSystemDirectoryHandle
  digest?: string
  savedAt?: string
}

interface WritableDirectory extends FileSystemDirectoryHandle {
  queryPermission: (options: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission: (options: { mode: 'readwrite' }) => Promise<PermissionState>
}

export const folderName = 'Zelda Notes Backups'
export const latestName = 'latest.json'

export function directoryPermission(directory: FileSystemDirectoryHandle, request = false) {
  const handle = directory as WritableDirectory
  return request ? handle.requestPermission({ mode: 'readwrite' }) : handle.queryPermission({ mode: 'readwrite' })
}

async function getFile(directory: FileSystemDirectoryHandle, name: string) {
  try {
    return await (await directory.getFileHandle(name)).getFile()
  }
  catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError')
      return
    throw e
  }
}

async function digest(data: Blob) {
  const bytes = await crypto.subtle.digest('SHA-256', await data.arrayBuffer())
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function readLatest(directory: FileSystemDirectoryHandle) {
  const file = await getFile(directory, latestName)
  if (!file?.size)
    return
  const backup = await readBackupFile(file)
  const hasProgress = backup.annotations.length > 0 || backup.profiles.some(profile => profile.snapshot)
  return { file, savedAt: backup.exportedAt, digest: await digest(file), hasProgress }
}

// The replacement is committed only by close(). Never truncate or remove the old file first.
async function writeFile(directory: FileSystemDirectoryHandle, name: string, data: Blob) {
  const handle = await directory.getFileHandle(name, { create: true })
  const stream = await handle.createWritable()
  try {
    await stream.write(data)
    await stream.close()
  }
  catch (e) {
    await stream.abort().catch(() => {})
    throw e
  }
}

function checkpointName() {
  const now = new Date()
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(value => String(value).padStart(2, '0')).join('-')
  return `before-${localBackupDate(now)}T${time}-${crypto.randomUUID()}.json`
}

async function prune(directory: FileSystemDirectoryHandle, now: Date) {
  const cutoff = new Date(now)
  cutoff.setDate(now.getDate() - 29)
  const oldestDay = localBackupDate(cutoff)
  for await (const name of directory.keys()) {
    const date = /^daily-(\d{4}-\d{2}-\d{2})\.json$/.exec(name)?.[1]
    if (!date || date >= oldestDay)
      continue
    const file = await getFile(directory, name)
    if (!file)
      continue
    // Leave unrelated or unrecognizable files alone, even in the dedicated subfolder.
    const backup = await readBackupFile(file).catch(() => undefined)
    if (backup?.format === 'zelda-notes' && localBackupDate(new Date(backup.exportedAt)) === date)
      await directory.removeEntry(name)
  }
}

export async function writeBackup(folder: BackupFolder, snapshot: ProgressBackup, kind: 'auto' | 'checkpoint' | 'resume') {
  if (!snapshot.profiles.length)
    throw new AppError('error.backup-empty')
  const { directory } = folder
  if (await directoryPermission(directory) !== 'granted')
    throw new AppError('error.backup-permission')
  backupSchema.parse(snapshot)
  const data = new Blob([JSON.stringify(snapshot)], { type: 'application/json' })
  if (data.size > 30_000_000)
    throw new AppError('error.backup-too-large')
  if (kind === 'checkpoint') {
    await writeFile(directory, checkpointName(), data)
    return folder
  }
  const latest = await readLatest(directory)
  if (latest?.digest !== folder.digest)
    throw new AppError('error.backup-conflict')
  if (kind === 'auto' && latest?.hasProgress && !snapshot.annotations.length && !snapshot.profiles.some(profile => profile.snapshot))
    throw new AppError('error.backup-conflict')
  if (latest && kind === 'resume')
    await writeFile(directory, checkpointName(), latest.file)

  if (latest && kind === 'auto' && latest.digest === await digest(new Blob([JSON.stringify({ ...snapshot, exportedAt: latest.savedAt })])))
    return folder

  const now = new Date(snapshot.exportedAt)
  const daily = `daily-${localBackupDate(now)}.json`
  const existing = await getFile(directory, daily)
  if (!existing?.size)
    await writeFile(directory, daily, data)

  const hash = await digest(data)
  await writeFile(directory, latestName, data)
  // Retention is best effort and must never invalidate a successful save.
  if (!existing?.size)
    await prune(directory, now).catch(() => {})
  return { ...folder, digest: hash, savedAt: snapshot.exportedAt }
}
