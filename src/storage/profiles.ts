import type { EntityTable, Table } from 'dexie'
import type { BackupFolder } from './file-backups'
import type { CatalogPoint, ChestType, GameId, GameMode, GameSnapshot, PointAnnotation } from '@/domain/game'
import type { HeroPath } from '@/games/hero-path'
import { Dexie } from 'dexie'
import { AppError } from '@/domain/errors'
import { collectionSnapshot } from '@/domain/game'
import { planProgressImport } from '@/domain/import-progress'
import { legacyName } from './legacy'

export interface SaveProfile {
  id: string
  name: string
  game: GameId
  mode: GameMode
  updatedAt: string
  snapshot?: GameSnapshot
  heroPath?: HeroPath
  zeldaNotesAccountId?: string
  zeldaNotesSyncedAt?: string
}
export interface ProfileView {
  profileId: string
  categories: string[] | null
  status: 'all' | 'incomplete'
  layer: 'surface' | 'sky' | 'depths'
  search: string
  heroPathVisible?: boolean
  chestTypes?: ChestType[]
  towerId?: string
  routePointId?: string
}

export function defaultView(profileId: string, browsing = false): ProfileView {
  return {
    profileId,
    categories: browsing ? ['shrine', 'village'] : ['shrine', 'korok', 'chest', 'village'],
    status: 'incomplete',
    layer: 'surface',
    search: '',
  }
}

export const db = new Dexie('zelda-notes') as Dexie & {
  profiles: EntityTable<SaveProfile, 'id'>
  annotations: Table<PointAnnotation, [string, string]>
  views: EntityTable<ProfileView, 'profileId'>
  backupFolders: EntityTable<BackupFolder, 'id'>
}
defineProfileSchema(db)
db.version(8).stores({ migrations: '&id' })
db.version(9).stores({ backupFolders: '&id' })
db.on('ready', migrateLegacyDatabase, true)

function defineProfileSchema(db: Dexie) {
  db.version(1).stores({ profiles: '&id, name, game, updatedAt' })
  db.version(2).stores({
    profiles: '&id, name, game, mode, updatedAt',
    annotations: '[profileId+pointId], profileId, pointId',
    imports: '++id, profileId, importedAt',
    views: '&profileId',
  })

  // Historical schema for existing IndexedDB databases.
  db.version(3).stores({ pins: '&id, profileId' })
  db.version(4).stores({}).upgrade((transaction) => {
    return transaction.table('profiles').toCollection().modify((profile) => {
      profile.snapshot = collectionSnapshot(profile.snapshot)
    })
  })
  db.version(5).stores({}).upgrade((transaction) => {
    return transaction.table('views').toCollection().modify((view) => {
      if (view.categories?.length === 0)
        view.categories = null
    })
  })

  db.version(6).stores({}).upgrade(async (transaction) => {
    await transaction.table('annotations').toCollection().modify((annotation) => {
      delete annotation.ignored
      if (annotation.status === 'unknown')
        delete annotation.status
    })
    await transaction.table('views').toCollection().modify((view) => {
      delete view.hideIgnored
    })
  })

  db.version(7).stores({}).upgrade(async (transaction) => {
    const table = transaction.table('annotations')
    const records: PointAnnotation[] = await table.toArray()
    const key = (record: PointAnnotation) => `${record.profileId}\0${record.pointId}`
    const shared = new Map(records.map(record => [key(record), record]))
    const legacy: [string, string][] = []
    const migrated = new Map<string, PointAnnotation>()
    // Preserve marks from the earlier route preview in the shared quest records.
    for (const record of records) {
      const match = /^route:taksaru:\d+:accept:((?:quest|shrine-quest):[^:]+)(?::\d+)?$/.exec(record.pointId)
      if (!match)
        continue
      const target = { ...record, pointId: match[1] }
      const existing = shared.get(key(target))
      if (!existing || target.updatedAt > existing.updatedAt) {
        shared.set(key(target), target)
        migrated.set(key(target), target)
      }
      legacy.push([record.profileId, record.pointId])
    }
    if (migrated.size)
      await table.bulkPut([...migrated.values()])
    if (legacy.length)
      await table.bulkDelete(legacy)
  })
}

async function migrateLegacyDatabase(target: Dexie) {
  const migrations = target.table('migrations')
  const id = 'storage-rename'
  const state = await migrations.get(id)
  if (state?.done)
    return
  if (!state) {
    if (!await Dexie.exists(legacyName)) {
      await migrations.put({ id, done: true })
      return
    }
    const source = new Dexie(legacyName)
    defineProfileSchema(source)
    try {
      await source.open()
      const tables = await source.transaction('r', source.tables, () =>
        Promise.all(source.tables.map(async table => ({ name: table.name, rows: await table.toArray() }))))
      // Serialize competing tabs. A conflict or quota error rolls back the entire copy.
      await target.transaction('rw', target.tables, async () => {
        if (await migrations.get(id))
          return
        for (const { name, rows } of tables)
          await target.table(name).bulkAdd(rows)
        await migrations.add({ id, done: false })
      })
    }
    finally {
      source.close()
    }
  }
  // A failed cleanup can be retried without importing deleted profiles again.
  try {
    await Dexie.delete(legacyName)
  }
  catch {
    return
  }
  await migrations.put({ id, done: true })
}

// The map and route panels can write independently, including delayed filter updates.
export function updateProfileView(profileId: string, changes: Partial<Omit<ProfileView, 'profileId'>>) {
  return db.transaction('rw', db.profiles, db.views, async () => {
    if (!await db.profiles.where('id').equals(profileId).count())
      return
    const previous = await db.views.get(profileId) ?? defaultView(profileId)
    await db.views.put({ ...previous, ...changes, profileId })
  })
}

export async function listProfiles() {
  const profiles = await db.profiles.orderBy('updatedAt').reverse().toArray()
  return profiles.map(profile => profile.snapshot ? { ...profile, snapshot: collectionSnapshot(profile.snapshot) } : profile)
}

function validateProfileName(name: string) {
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > 80)
    throw new AppError('error.profile-invalid-name')
  return trimmed
}

export async function createProfile(game: GameId, name: string, mode: GameMode = 'normal') {
  if (game === 'totk' && mode === 'master')
    throw new AppError('error.totk-master-mode')
  const profile: SaveProfile = {
    id: crypto.randomUUID(),
    name: validateProfileName(name),
    game,
    mode: mode === 'master' ? 'master' : 'normal',
    updatedAt: new Date().toISOString(),
  }
  await db.profiles.add(profile)
  return profile
}

export async function setProfileMode(id: string, mode: 'normal' | 'master') {
  return db.transaction('rw', db.profiles, async () => {
    const profile = await db.profiles.get(id)
    if (!profile)
      throw new AppError('error.profile-missing')
    if (profile.game === 'totk' && mode === 'master')
      throw new AppError('error.totk-master-mode')
    await db.profiles.update(id, { mode, updatedAt: new Date().toISOString() })
  })
}

export function saveProfile(snapshot: GameSnapshot, name: string, id?: string, mode: GameMode = 'unknown', updateCatalog?: CatalogPoint[], heroPath?: HeroPath) {
  return db.transaction('rw', [db.profiles, db.annotations], async () => {
    const existing = id ? await db.profiles.get(id) : undefined
    if (id && !existing)
      throw new AppError('error.import-target-missing')
    if (existing && existing.game !== snapshot.game)
      throw new AppError('error.import-game-mismatch')
    if (existing && existing.mode !== 'unknown' && mode !== 'unknown' && existing.mode !== mode)
      throw new AppError('error.import-mode-mismatch')
    if (mode === 'master' && snapshot.game === 'totk')
      throw new AppError('error.totk-master-mode')
    const normalizedName = name.trim() || `${snapshot.game.toUpperCase()} · ${mode === 'master' ? '大师模式' : mode === 'normal' ? '普通模式' : '存档'}`
    if (normalizedName.length > 80)
      throw new AppError('error.profile-name-too-long')
    if (existing && updateCatalog) {
      const annotations = await db.annotations.where('profileId').equals(existing.id).toArray()
      const plan = planProgressImport(snapshot, updateCatalog, annotations, existing.snapshot)
      await db.annotations.bulkDelete(plan.removed.map(pointId => [existing.id, pointId]))
    }
    const profile = {
      id: id ?? crypto.randomUUID(),
      name: normalizedName,
      game: snapshot.game,
      mode: snapshot.game === 'totk' ? 'normal' : mode === 'unknown' ? existing?.mode ?? 'unknown' : mode,
      updatedAt: new Date().toISOString(),
      snapshot: collectionSnapshot(snapshot),
      heroPath,
      ...(existing?.zeldaNotesAccountId ? { zeldaNotesAccountId: existing.zeldaNotesAccountId } : {}),
      ...(existing?.zeldaNotesSyncedAt ? { zeldaNotesSyncedAt: existing.zeldaNotesSyncedAt } : {}),
    } satisfies SaveProfile
    await db.profiles.put(profile)
    return profile
  })
}

export async function renameProfile(id: string, name: string) {
  if (await db.profiles.update(id, { name: validateProfileName(name) }) === 0)
    throw new AppError('error.profile-missing')
}

export async function setProfileNotesAccount(id: string, accountId?: string) {
  const existing = await db.profiles.get(id)
  if (!existing)
    throw new AppError('error.profile-missing')
  if (existing.game !== 'botw')
    return
  const nextAccountId = accountId?.trim() || undefined
  const changed = existing.zeldaNotesAccountId !== nextAccountId
  await db.profiles.put({
    ...existing,
    zeldaNotesAccountId: nextAccountId,
    zeldaNotesSyncedAt: changed ? undefined : existing.zeldaNotesSyncedAt,
  })
}

export function deleteProfile(id: string) {
  const legacyImports = db.table('imports')
  return db.transaction('rw', [db.profiles, db.annotations, legacyImports, db.views], async () => {
    await db.annotations.where('profileId').equals(id).delete()
    await legacyImports.where('profileId').equals(id).delete()
    await db.views.delete(id)
    await db.profiles.delete(id)
  })
}

export function listAnnotations(profileId: string) {
  return db.annotations.where('profileId').equals(profileId).toArray()
}

export function putAnnotation(annotation: PointAnnotation) {
  return db.transaction('rw', db.profiles, db.annotations, async () => {
    if (!await db.profiles.get(annotation.profileId))
      throw new AppError('error.profile-missing')
    if (!annotation.status && annotation.discovered === undefined) {
      await db.annotations.delete([annotation.profileId, annotation.pointId])
      return
    }
    const record = {
      ...annotation,
      completedAt: annotation.status === 'complete' ? annotation.completedAt ?? annotation.updatedAt : undefined,
    }
    await db.annotations.put(record)
    return record
  })
}
