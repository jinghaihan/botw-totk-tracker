export const importFileAccept = '.sav,.json,application/json'

export function isBackupFile(file: File) {
  return file.name.toLowerCase().endsWith('.json') || file.type === 'application/json'
}

async function entryFiles(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
    Object.defineProperty(file, 'webkitRelativePath', { value: entry.fullPath.replace(/^\//, ''), configurable: true })
    return [file]
  }
  if (!entry.isDirectory)
    return []
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const files: File[] = []
  // Chromium can return a directory in multiple batches of at most 100 entries.
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
    if (!batch.length)
      return files
    for (const child of batch)
      files.push(...await entryFiles(child))
  }
}

export async function readDroppedFiles(transfer: Pick<DataTransfer, 'items' | 'files'>) {
  // Capture the entries before the drop event's protected data store closes.
  const entries = Array.from(transfer.items).filter(item => item.kind === 'file').map(item => ({
    entry: item.webkitGetAsEntry?.(),
    file: item.getAsFile(),
  }))
  const fallback = Array.from(transfer.files)
  const files: File[] = []
  for (const { entry, file } of entries) {
    if (entry)
      files.push(...await entryFiles(entry))
    else if (file)
      files.push(file)
  }
  if (!entries.length)
    files.push(...fallback)
  const source = entries.some(({ entry }) => entry?.isDirectory) || files.length > 1 || files.some(file => file.webkitRelativePath?.includes('/')) ? 'folder' : 'file'
  return { files, source } as const
}
