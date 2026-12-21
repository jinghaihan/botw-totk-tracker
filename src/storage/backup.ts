import type { ProfileView, SaveProfile } from './profiles'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { chestTypes, collectionSnapshot } from '@/domain/game'
import { legacyName } from './legacy'
import { db } from './profiles'

const id = z.string().min(1).max(200)
const text = z.string().max(4000)
const finite = z.number().finite()
const snapshot = z.object({
  game: z.enum(['botw', 'totk']),
  filename: text,
  fingerprint: z.string().regex(/^[a-f\d]{64}$/),
  importedAt: z.iso.datetime(),
  size: finite.nonnegative(),
  progress: z.array(z.object({ id, label: text, done: finite, total: finite })),
  milestones: z.array(z.object({ label: text, complete: z.boolean() })),
  scalars: z.record(z.string().regex(/^\d+$/), z.number().int().min(0).max(0xFFFFFFFF)),
  guids: z.array(z.string().regex(/^\d+$/)).max(20000),
})
const change = z.object({ id, name: text })
const heroPath = z.object({
  segments: z.array(z.object({
    layer: z.enum(['surface', 'sky', 'depths']),
    points: z.array(z.tuple([finite.min(-8192).max(8192), finite.min(-8192).max(8192)])).max(500000),
    end: z.enum(['warp', 'death']).optional(),
  })).max(100000),
}).superRefine((path, ctx) => {
  if (path.segments.reduce((count, segment) => count + segment.points.length, 0) > 500000)
    ctx.addIssue({ code: 'custom', message: 'Too many Hero’s Path points.' })
})
export const backupSchema = z.object({
  format: z.enum(['zelda-notes', legacyName]),
  version: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  exportedAt: z.iso.datetime(),
  profiles: z.array(z.object({ id, name: z.string().min(1).max(80), game: z.enum(['botw', 'totk']), mode: z.enum(['normal', 'master', 'unknown']), updatedAt: z.iso.datetime(), snapshot: snapshot.optional(), heroPath: heroPath.optional() })).max(100),
  annotations: z.array(z.object({ profileId: id, pointId: id, status: z.enum(['complete', 'incomplete', 'unknown']).optional().transform(status => status === 'unknown' ? undefined : status), discovered: z.boolean().optional(), updatedAt: z.iso.datetime(), completedAt: z.iso.datetime().optional() })).max(100000),
  imports: z.array(z.object({ profileId: id, importedAt: z.iso.datetime(), filename: text, fingerprint: text, initial: z.boolean(), changes: z.array(change), regressions: z.array(change).optional() })).max(10000),
  views: z.array(z.object({ profileId: id, categories: z.array(id).nullable(), status: z.enum(['all', 'complete', 'incomplete', 'unknown', 'found-unfinished', 'shrine-chests']).transform((status): ProfileView['status'] => status === 'all' ? 'all' : 'incomplete'), layer: z.enum(['surface', 'sky', 'depths']), search: text, heroPathVisible: z.boolean().optional(), chestTypes: z.array(z.enum(chestTypes)).max(4).optional(), towerId: id.optional(), routePointId: id.optional() })).max(100),
}).superRefine((backup, ctx) => {
  const ids = new Set(backup.profiles.map(p => p.id))
  if (ids.size !== backup.profiles.length)
    ctx.addIssue({ code: 'custom', message: '备份包含重复的 Profile。' })
  for (const p of backup.profiles) {
    if ((p.snapshot ? p.game !== p.snapshot.game : backup.version < 3) || (p.game === 'totk' && p.mode === 'master'))
      ctx.addIssue({ code: 'custom', message: 'Profile 的游戏类型不一致。' })
  }
  for (const entry of [...backup.annotations, ...backup.imports, ...backup.views]) {
    if (!ids.has(entry.profileId))
      ctx.addIssue({ code: 'custom', message: '备份包含没有对应 Profile 的记录。' })
  }
})

export type ProgressBackup = Awaited<ReturnType<typeof exportBackup>>

export async function readBackupFile(file: File) {
  if (file.size > 30_000_000)
    throw new AppError('error.backup-too-large')
  try {
    return backupSchema.parse(JSON.parse(await file.text()))
  }
  catch {
    throw new AppError('error.backup-invalid')
  }
}

export async function exportBackup(profileId?: string) {
  return db.transaction('r', [db.profiles, db.annotations, db.views], async () => {
    const profiles = (profileId ? await db.profiles.where('id').equals(profileId).toArray() : await db.profiles.toArray()).map(({ zeldaNotesAccountId: _account, zeldaNotesSyncedAt: _synced, ...profile }) => ({ ...profile, snapshot: profile.snapshot && collectionSnapshot(profile.snapshot) }))
    return {
      format: 'zelda-notes' as const,
      version: profiles.some(profile => !profile.snapshot) ? 3 as const : 2 as const,
      exportedAt: new Date().toISOString(),
      profiles,
      annotations: (profileId ? await db.annotations.where('profileId').equals(profileId).toArray() : await db.annotations.toArray()).filter(a => (a.status || a.discovered !== undefined) && !a.pointId.startsWith('custom:')).map(({ profileId, pointId, status, discovered, updatedAt, completedAt }) => ({ profileId, pointId, status, discovered, updatedAt, completedAt: status === 'complete' ? completedAt ?? updatedAt : undefined })),
      imports: [], // Reserved in the portable backup format.
      views: profileId ? await db.views.where('profileId').equals(profileId).toArray() : await db.views.toArray(),
    }
  })
}

export function isBackupTargetCompatible(source: Pick<SaveProfile, 'game' | 'mode'>, target: SaveProfile) {
  return source.game === target.game && (source.mode === 'unknown' || target.mode === 'unknown' || source.mode === target.mode)
}

export async function readProfileBackup(file: File, target: SaveProfile) {
  const backup = await readBackupFile(file)
  if (!backup.profiles.length)
    throw new AppError('error.backup-empty')
  const sources = backup.profiles.filter(profile => isBackupTargetCompatible(profile, target))
  if (!sources.length)
    throw new AppError(backup.profiles.some(profile => profile.game === target.game) ? 'error.import-mode-mismatch' : 'error.import-game-mismatch')
  const selected = sources.length === 1 ? sources[0] : sources.find(profile => profile.id === target.id)
  return { backup, sources, selectedId: selected?.id ?? '', filename: file.name }
}

export async function restoreProfileBackup(backup: z.infer<typeof backupSchema>, sourceId: string, targetId: string) {
  const source = backup.profiles.find(profile => profile.id === sourceId)
  if (!source)
    throw new AppError('error.backup-invalid')
  // Never pass unrelated profiles through to the bulk importer, which would create copies.
  return applyBackup({
    ...backup,
    profiles: [source],
    annotations: backup.annotations.filter(a => a.profileId === sourceId),
    views: backup.views.filter(v => v.profileId === sourceId),
    imports: [],
  }, { [sourceId]: targetId }, true)
}

export async function restoreBackup(input: unknown, targets: Record<string, string> = {}) {
  return applyBackup(backupSchema.parse(input), targets)
}

async function applyBackup(backup: z.infer<typeof backupSchema>, targets: Record<string, string>, keepTargetIdentity = false) {
  const ids = new Map(backup.profiles.map(p => [p.id, targets[p.id] && targets[p.id] !== 'new' ? targets[p.id]! : crypto.randomUUID()]))
  if (new Set(ids.values()).size !== ids.size)
    throw new AppError('error.backup-target-reused')
  const legacyImports = db.table('imports')
  await db.transaction('rw', [db.profiles, db.annotations, db.views, legacyImports], async () => {
    const existing = new Map<string, SaveProfile>()
    for (const profile of backup.profiles) {
      if (!targets[profile.id] || targets[profile.id] === 'new')
        continue
      const targetId = ids.get(profile.id)!
      const target = await db.profiles.get(targetId)
      if (!target)
        throw new AppError('error.import-target-missing')
      if (target.game !== profile.game)
        throw new AppError('error.import-game-mismatch')
      if (!isBackupTargetCompatible(profile, target))
        throw new AppError('error.import-mode-mismatch')
      existing.set(targetId, target)
    }
    for (const targetId of existing.keys()) {
      await db.annotations.where('profileId').equals(targetId).delete()
      await db.views.delete(targetId)
      await legacyImports.where('profileId').equals(targetId).delete()
    }
    await db.profiles.bulkPut(backup.profiles.map((p) => {
      const id = ids.get(p.id)!
      const target = existing.get(id)
      return {
        ...p,
        ...(keepTargetIdentity && target && { name: target.name, zeldaNotesAccountId: target.zeldaNotesAccountId }),
        id,
        mode: p.mode === 'unknown' ? target?.mode ?? p.mode : p.mode,
        updatedAt: target ? new Date().toISOString() : p.updatedAt,
        snapshot: p.snapshot && collectionSnapshot(p.snapshot),
      }
    }))
    await db.annotations.bulkAdd(backup.annotations.filter(a => (a.status || a.discovered !== undefined) && !a.pointId.startsWith('custom:')).map(a => ({ ...a, profileId: ids.get(a.profileId)!, completedAt: a.status === 'complete' ? a.completedAt ?? a.updatedAt : undefined })))
    await db.views.bulkAdd(backup.views.map(v => ({ ...v, categories: backup.version === 1 && v.categories?.length === 0 ? null : v.categories, profileId: ids.get(v.profileId)! })))
  })
  return [...ids.values()]
}

export async function downloadBackup(profileId?: string) {
  downloadSnapshot(await exportBackup(profileId))
}

export function localBackupDate(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function downloadSnapshot(backup: ProgressBackup) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `zelda-notes-${localBackupDate(new Date())}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
