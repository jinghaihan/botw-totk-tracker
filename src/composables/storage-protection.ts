import type { InjectionKey } from 'vue'
import type { ProgressBackup } from '@/storage/backup'
import type { BackupFolder } from '@/storage/file-backups'
import { liveQuery } from 'dexie'
import { inject, ref, shallowRef } from 'vue'
import { AppError } from '@/domain/errors'
import { downloadSnapshot, exportBackup } from '@/storage/backup'
import { directoryPermission, folderName, readLatest, writeBackup } from '@/storage/file-backups'
import { db } from '@/storage/profiles'

type Picker = (options: { mode: 'readwrite', id: string }) => Promise<FileSystemDirectoryHandle>
const lastProfileKey = 'zelda-notes:has-profiles'

function rememberedProfiles() {
  try {
    return Boolean(localStorage.getItem(lastProfileKey) || localStorage.getItem('zelda-notes:active-profile'))
  }
  catch {
    return false
  }
}

function rememberProfiles(present: boolean) {
  try {
    if (present)
      localStorage.setItem(lastProfileKey, '1')
    else
      localStorage.removeItem(lastProfileKey)
  }
  catch { /* The database and file backups do not depend on preferences. */ }
}

export function createStorageProtection() {
  const picker = (window as Window & { showDirectoryPicker?: Picker }).showDirectoryPicker
  const storage = navigator.storage
  const canPersist = typeof storage?.persist === 'function' && typeof storage.persisted === 'function'
  const persistent = ref<boolean>()
  const directory = shallowRef<BackupFolder>()
  const candidate = shallowRef<BackupFolder>()
  const fileError = shallowRef<AppError>()
  const databaseError = ref(false)
  const hadProfiles = rememberedProfiles()
  const missing = ref(false)
  const memory = shallowRef<ProgressBackup>()
  const pending = ref(false)
  const busy = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let queue = Promise.resolve()
  let stop: (() => void) | undefined
  let initial = true

  async function persist() {
    if (!canPersist)
      return
    try {
      if (!await storage.persisted())
        await storage.persist()
      persistent.value = await storage.persisted()
    }
    catch {
      persistent.value = false
    }
  }

  // Serialize folder updates both within this tab and across tabs of this origin.
  function exclusive<T>(action: () => Promise<T>) {
    const result = queue.then(() => navigator.locks ? navigator.locks.request('zelda-notes:file-backup', action) : action())
    queue = result.then(() => {}, () => {})
    return result
  }

  function report(e: unknown) {
    cancelTimer()
    fileError.value = e instanceof DOMException && e.name === 'NotAllowedError'
      ? new AppError('error.backup-permission')
      : AppError.from(e, 'error.backup-write')
  }

  function cancelTimer() {
    clearTimeout(timer)
    timer = undefined
    pending.value = false
  }

  async function save(kind: 'auto' | 'checkpoint' | 'resume' = 'auto', selected?: BackupFolder) {
    if (kind !== 'checkpoint')
      cancelTimer()
    await exclusive(async () => {
      const folder = selected ?? await db.backupFolders.get('auto')
      if (!folder) {
        if (directory.value)
          throw new AppError('error.backup-permission')
        return
      }
      const snapshot = await exportBackup()
      if (!snapshot.profiles.length) {
        if (selected && !selected.digest) {
          await db.backupFolders.put(selected)
          directory.value = selected
          candidate.value = undefined
        }
        if (kind !== 'checkpoint')
          fileError.value = undefined
        return
      }
      memory.value = snapshot
      const next = await writeBackup(folder, snapshot, kind)
      if (kind !== 'checkpoint') {
        if (next !== folder || selected)
          await db.backupFolders.put(next)
        directory.value = next
        fileError.value = undefined
        if (selected)
          candidate.value = undefined
      }
    })
  }

  async function checkpoint() {
    try {
      await save('checkpoint')
    }
    catch (e) {
      report(e)
      throw new AppError('error.backup-blocked')
    }
  }

  async function run(action: () => Promise<void>) {
    if (busy.value)
      return
    busy.value = true
    try {
      await action()
    }
    catch (e) {
      report(e)
    }
    finally {
      busy.value = false
    }
  }

  function connect() {
    return run(async () => {
      if (!picker)
        return
      const parent = await picker.call(window, { mode: 'readwrite', id: 'zelda-notes' }).catch((e) => {
        if (e instanceof DOMException && e.name === 'AbortError')
          return
        throw e
      })
      if (!parent)
        return
      const handle = parent.name === folderName ? parent : await parent.getDirectoryHandle(folderName, { create: true })
      const previous = await readLatest(handle)
      const selection: BackupFolder = { id: 'auto', label: parent.name || folderName, directory: handle, digest: previous?.digest, savedAt: previous?.savedAt }
      if (previous) {
        fileError.value = undefined
        candidate.value = selection
        return
      }
      await save('auto', selection)
      fileError.value = undefined
    })
  }

  function enableSelected() {
    const selected = candidate.value
    if (selected)
      return run(() => save('resume', selected))
  }

  function retry() {
    return run(async () => {
      if (directory.value && await directoryPermission(directory.value.directory, true) !== 'granted')
        throw new AppError('error.backup-permission')
      await save()
    })
  }

  function disconnect() {
    return run(async () => {
      await exclusive(() => db.backupFolders.delete('auto'))
      cancelTimer()
      directory.value = undefined
      candidate.value = undefined
      fileError.value = undefined
    })
  }

  function preview(load: (file: File) => void) {
    return run(async () => {
      const folder = candidate.value ?? directory.value
      if (!folder)
        return
      const latest = await readLatest(folder.directory)
      if (!latest)
        throw new AppError('error.backup-empty')
      load(latest.file)
    })
  }

  function flush() {
    if (pending.value && !databaseError.value && !fileError.value && !missing.value)
      void save().catch(report)
  }
  // A fixed window avoids postponing backups indefinitely during continuous play.
  function schedule() {
    if (!directory.value || !memory.value || timer || databaseError.value || fileError.value || missing.value)
      return
    pending.value = true
    timer = setTimeout(flush, 30_000)
  }
  function onHidden() {
    if (document.visibilityState === 'hidden')
      flush()
  }

  function failed() {
    databaseError.value = true
    cancelTimer()
  }

  function start() {
    void persist()
    db.on('close', failed)
    const settings = liveQuery(() => db.backupFolders.get('auto')).subscribe({
      next: (value) => {
        const wasConnected = !!directory.value
        directory.value = value
        if (!value) {
          cancelTimer()
        }
        else {
          void directoryPermission(value.directory).then((permission) => {
            if (directory.value !== value)
              return
            if (permission !== 'granted')
              fileError.value = new AppError('error.backup-permission')
            else if (!wasConnected && !busy.value)
              schedule()
          }).catch(report)
        }
      },
      error: failed,
    })
    const progress = liveQuery(() => exportBackup()).subscribe({
      next: (snapshot) => {
        const first = initial
        initial = false
        if (!snapshot.profiles.length) {
          cancelTimer()
          if (memory.value || (first && hadProfiles))
            missing.value = true
          return
        }
        if (!memory.value)
          rememberProfiles(true)
        memory.value = snapshot
        missing.value = false
        schedule()
      },
      error: failed,
    })
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', flush)
    stop = () => {
      db.on('close').unsubscribe(failed)
      settings.unsubscribe()
      progress.unsubscribe()
      cancelTimer()
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', flush)
    }
  }

  function acknowledgeEmpty() {
    rememberProfiles(false)
    missing.value = false
    memory.value = undefined
  }

  return {
    start,
    stop: () => stop?.(),
    checkpoint,
    failed,
    connect,
    retry,
    disconnect,
    preview,
    enableSelected,
    canChoose: Boolean(picker),
    canPersist,
    persistent,
    directory,
    candidate,
    fileError,
    databaseError,
    missing,
    busy,
    pending,
    memory,
    acknowledgeEmpty,
    emergency: () => memory.value && downloadSnapshot(memory.value),
  }
}

export const STORAGE_PROTECTION: InjectionKey<ReturnType<typeof createStorageProtection>> = Symbol('storage-protection')
export function useStorageProtection() {
  return inject(STORAGE_PROTECTION)!
}
