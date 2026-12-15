import * as CRC32 from 'crc-32'
import { describe, expect, it } from 'vitest'
import { importFileAccept, isBackupFile, readDroppedFiles } from '../src/games/import-drop'
import { inspectSaveFolder } from '../src/games/import-folder'

function fileEntry(path: string, parts: BlobPart[] = []): FileSystemEntry {
  return {
    isFile: true,
    isDirectory: false,
    fullPath: path,
    file: (done: (file: File) => void) => queueMicrotask(() => done(new File(parts, path.split('/').at(-1)!))),
  } as unknown as FileSystemEntry
}

function directory(path: string, batches: FileSystemEntry[][]): FileSystemEntry {
  return {
    isFile: false,
    isDirectory: true,
    fullPath: path,
    createReader() {
      let index = 0
      return { readEntries: (done: (entries: FileSystemEntry[]) => void) => queueMicrotask(() => done(batches[index++] ?? [])) }
    },
  } as unknown as FileSystemEntry
}

function transfer(entries: FileSystemEntry[]): Pick<DataTransfer, 'items' | 'files'> {
  return {
    items: entries.map(entry => ({ kind: 'file', webkitGetAsEntry: () => entry, getAsFile: () => null })),
    files: [],
  } as unknown as Pick<DataTransfer, 'items' | 'files'>
}

function caption(hard: number) {
  const data = new ArrayBuffer(20)
  const view = new DataView(data)
  view.setUint32(4, 0xFFFFFFFF, true)
  view.setUint32(12, CRC32.str('AoC_HardMode_Enabled') >>> 0, true)
  view.setUint32(16, hard, true)
  return data
}

describe('unified import drop', () => {
  it('accepts JSON backups and game saves in the shared file picker', () => {
    expect(importFileAccept.split(',')).toEqual(expect.arrayContaining(['.sav', '.json', 'application/json']))
    expect(isBackupFile(new File([], 'PROGRESS.JSON'))).toBe(true)
    expect(isBackupFile(new File([], 'latest', { type: 'application/json' }))).toBe(true)
    expect(isBackupFile(new File([], 'game_data.sav'))).toBe(false)
  })

  it('accepts an individual backup through the file-only browser fallback', async () => {
    const file = new File(['{}'], 'backup.json')
    const input = { items: [], files: [file] } as unknown as Pick<DataTransfer, 'items' | 'files'>
    const result = await readDroppedFiles(input)
    expect(result.source).toBe('file')
    expect(result.files).toEqual([file])
  })

  it('reads every directory batch and preserves paths for mode and footprint pairing', async () => {
    const normal = directory('/export/0', [[fileEntry('/export/0/game_data.sav'), fileEntry('/export/0/caption.sav', [caption(0)])]])
    const master = directory('/export/7', [[fileEntry('/export/7/game_data.sav'), fileEntry('/export/7/caption.sav', [caption(1)])]])
    const tracker = directory('/export/tracker', [[fileEntry('/export/tracker/trackblock00.sav')], [fileEntry('/export/tracker/trackblock_hard00.sav')]])
    const input = transfer([directory('/export', [[normal], [master, tracker]])])
    const pending = readDroppedFiles(input)
    // The browser closes access to drag items once the event handler yields.
    Object.assign(input, { items: [], files: [] })
    const result = await pending
    expect(result.source).toBe('folder')
    expect(result.files).toHaveLength(6)
    const groups = await inspectSaveFolder(result.files)
    expect(groups).toHaveLength(2)
    expect(groups.find(group => group.mode === 'normal')?.candidates[0].pathFiles?.map(file => file.webkitRelativePath)).toEqual(['export/tracker/trackblock00.sav'])
    expect(groups.find(group => group.mode === 'master')?.candidates[0].pathFiles?.map(file => file.webkitRelativePath)).toEqual(['export/tracker/trackblock_hard00.sav'])
  })

  it('keeps a single-file directory distinct from a standalone file', async () => {
    const result = await readDroppedFiles(transfer([directory('/save', [[fileEntry('/save/progress.sav')]])]))
    expect(result.source).toBe('folder')
    expect(result.files[0].webkitRelativePath).toBe('save/progress.sav')
  })

  it('rejects directory read failures rather than importing a partial selection', async () => {
    const unreadable = {
      isDirectory: true,
      isFile: false,
      createReader: () => ({ readEntries: (_: unknown, reject: (error: Error) => void) => reject(new Error('Directory unavailable')) }),
    } as unknown as FileSystemEntry
    await expect(readDroppedFiles(transfer([unreadable]))).rejects.toThrow('Directory unavailable')
  })
})
