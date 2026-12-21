import { beforeEach, describe, expect, it } from 'vitest'
import { backupSchema, exportBackup, readProfileBackup, restoreBackup, restoreProfileBackup } from '@/storage/backup'
import { createProfile, db, listAnnotations, listProfiles, putAnnotation, saveProfile } from '@/storage/profiles'
import { snapshot } from './helpers/snapshot'

beforeEach(async () => {
  await db.transaction('rw', [db.profiles, db.annotations, db.views, db.table('imports')], async () => {
    for (const table of [db.profiles, db.annotations, db.views, db.table('imports')]) await table.clear()
  })
})
describe('profile row backup imports', () => {
  function file(data: unknown) {
    return new File([JSON.stringify(data)], 'progress.JSON')
  }

  it('round trips chest subtype selections while accepting older views without them', async () => {
    const source = await createProfile('botw', 'Chests', 'master')
    for (const chestTypes of [undefined, [], ['skull', 'ex'] as const]) {
      await db.views.put({ profileId: source.id, categories: ['chest'], status: 'all', layer: 'surface', search: '', chestTypes: chestTypes ? [...chestTypes] : undefined })
      const backup = backupSchema.parse(await exportBackup())
      expect(backup.views[0]?.chestTypes).toEqual(chestTypes)
    }
    const backup = await exportBackup()
    backup.views[0]!.chestTypes = ['invalid'] as never
    expect(backupSchema.safeParse(backup).success).toBe(false)
  })

  it('previews without writing and restores only the selected playthrough into the requested row', async () => {
    const source = await createProfile('botw', 'Source', 'master')
    const other = await createProfile('botw', 'Other', 'master')
    const normal = await createProfile('botw', 'Normal')
    for (const p of [source, other, normal])
      await putAnnotation({ profileId: p.id, pointId: p.name, status: 'complete', updatedAt: p.updatedAt })
    await db.views.put({ profileId: source.id, categories: null, status: 'all', layer: 'surface', search: '', routePointId: 'korok:T37' })
    const backup = await exportBackup()
    const target = await createProfile('botw', 'Target', 'master')
    await db.profiles.update(target.id, { zeldaNotesAccountId: 'linked' })
    await putAnnotation({ profileId: target.id, pointId: 'old', status: 'complete', updatedAt: target.updatedAt })
    const preview = await readProfileBackup(file(backup), target)
    expect(preview.selectedId).toBe('')
    expect(preview.sources.map(p => p.id).sort()).toEqual([source.id, other.id].sort())
    expect((await readProfileBackup(file(backup), other)).selectedId).toBe(other.id)
    expect((await readProfileBackup(file(backup), normal)).selectedId).toBe(normal.id)
    expect(await listAnnotations(target.id)).toMatchObject([{ pointId: 'old' }])
    await restoreProfileBackup(preview.backup, source.id, target.id)
    expect(await db.profiles.count()).toBe(4)
    expect(await db.profiles.get(target.id)).toMatchObject({ name: 'Target', zeldaNotesAccountId: 'linked' })
    expect(await db.views.get(target.id)).toMatchObject({ routePointId: 'korok:T37' })
    expect(await listAnnotations(target.id)).toMatchObject([{ pointId: 'Source', profileId: target.id }])
    for (const p of [source, other, normal])
      expect(await listAnnotations(p.id)).toMatchObject([{ pointId: p.name, profileId: p.id }])
  })

  it('rejects invalid, empty or incompatible backups before confirmation and rechecks the target on write', async () => {
    const source = await createProfile('botw', 'Source', 'master')
    const target = await createProfile('botw', 'Target', 'master')
    const data = await exportBackup(source.id)
    await expect(readProfileBackup(file({}), target)).rejects.toThrow('error.backup-invalid')
    await expect(readProfileBackup(file({ ...data, profiles: [], views: [] }), target)).rejects.toThrow('error.backup-empty')
    await expect(readProfileBackup(file(data), { ...target, mode: 'normal' })).rejects.toThrow('error.import-mode-mismatch')
    await expect(readProfileBackup(file(data), { ...target, game: 'totk', mode: 'normal' })).rejects.toThrow('error.import-game-mismatch')
    const preview = await readProfileBackup(file(data), target)
    expect(preview.selectedId).toBe(source.id)
    await db.profiles.update(target.id, { mode: 'normal' })
    await expect(restoreProfileBackup(preview.backup, source.id, target.id)).rejects.toThrow('error.import-mode-mismatch')
    expect(await db.profiles.get(target.id)).toMatchObject({ name: 'Target', mode: 'normal' })
  })
})

describe('portable backups', () => {
  it('creates independent copies with the exact original name, including an 80-character name', async () => {
    const name = 'A'.repeat(80)
    const original = await createProfile('botw', name, 'master')
    const backup = await exportBackup(original.id)
    const [first] = await restoreBackup(backup)
    const [second] = await restoreBackup(await exportBackup(first))
    expect(new Set([original.id, first, second]).size).toBe(3)
    expect((await listProfiles()).map(profile => profile.name)).toEqual([name, name, name])
  })

  it('replaces a selected profile completely while preserving its identity and other playthroughs', async () => {
    const original = await createProfile('botw', 'Original master playthrough', 'master')
    await putAnnotation({ profileId: original.id, pointId: 'chest:backup', status: 'complete', updatedAt: original.updatedAt })
    await db.views.put({ profileId: original.id, categories: ['hinox'], status: 'incomplete', layer: 'surface', search: 'backup', towerId: 'tower:great-plateau-tower', routePointId: 'korok:P10' })
    const backup = await exportBackup(original.id)
    const other = await createProfile('botw', 'Another playthrough', 'master')
    await putAnnotation({ profileId: other.id, pointId: 'chest:other', status: 'complete', updatedAt: other.updatedAt })
    await db.profiles.put({ ...original, name: 'Unwanted suffix', updatedAt: '2020-01-01T00:00:00.000Z', snapshot: snapshot(), heroPath: { segments: [] } })
    await putAnnotation({ profileId: original.id, pointId: 'chest:stale', status: 'incomplete', updatedAt: original.updatedAt })
    await db.views.put({ profileId: original.id, categories: ['chest'], status: 'all', layer: 'surface', search: 'stale' })
    await db.table('imports').add({ profileId: original.id, importedAt: original.updatedAt })

    expect(await restoreBackup(backup, { [original.id]: original.id })).toEqual([original.id])
    expect(await db.profiles.count()).toBe(2)
    const restored = await db.profiles.get(original.id)
    expect(restored).toMatchObject({ id: original.id, name: original.name, game: 'botw', mode: 'master' })
    expect(restored?.updatedAt).not.toBe('2020-01-01T00:00:00.000Z')
    expect(restored?.snapshot).toBeUndefined()
    expect(restored?.heroPath).toBeUndefined()
    expect(await listAnnotations(original.id)).toEqual(backup.annotations)
    expect(await db.views.get(original.id)).toEqual(backup.views[0])
    expect(await db.table('imports').where('profileId').equals(original.id).count()).toBe(0)
    expect(await db.profiles.get(other.id)).toEqual(other)
    expect(await listAnnotations(other.id)).toHaveLength(1)

    await putAnnotation({ profileId: original.id, pointId: 'chest:later', status: 'complete', updatedAt: original.updatedAt })
    await restoreBackup(backup, { [original.id]: original.id })
    expect(await db.profiles.count()).toBe(2)
    expect(await listAnnotations(original.id)).toEqual(backup.annotations)
  })

  it('restores multiple profiles with a mix of existing and new targets', async () => {
    const first = await createProfile('botw', 'BOTW', 'master')
    const second = await createProfile('totk', 'TOTK')
    await putAnnotation({ profileId: second.id, pointId: 'chest:totk', status: 'complete', updatedAt: second.updatedAt })
    const backup = await exportBackup()
    const ids = await restoreBackup(backup, { [first.id]: first.id, [second.id]: 'new' })
    const restoredSecond = ids[backup.profiles.findIndex(profile => profile.id === second.id)]!
    expect(ids).toContain(first.id)
    expect(restoredSecond).not.toBe(second.id)
    expect(await db.profiles.count()).toBe(3)
    expect(await listAnnotations(restoredSecond)).toMatchObject([{ pointId: 'chest:totk', profileId: restoredSecond }])
  })

  it.each([
    ['totk', 'normal', 'error.import-game-mismatch'],
    ['botw', 'master', 'error.import-mode-mismatch'],
  ] as const)('rejects an incompatible %s %s target without changing it', async (game, mode, message) => {
    const source = await createProfile('botw', 'Source')
    const target = await createProfile(game, 'Target', mode)
    const backup = await exportBackup(source.id)
    await expect(restoreBackup(backup, { [source.id]: target.id })).rejects.toThrow(message)
    expect(await db.profiles.get(target.id)).toEqual(target)
    expect(await db.profiles.count()).toBe(2)
  })

  it('rejects a missing target or multiple sources replacing the same target', async () => {
    const first = await createProfile('botw', 'First')
    const second = await createProfile('botw', 'Second')
    const backup = await exportBackup()
    await expect(restoreBackup(backup, { [first.id]: 'missing' })).rejects.toThrow('error.import-target-missing')
    await expect(restoreBackup(backup, { [first.id]: first.id, [second.id]: first.id })).rejects.toThrow('error.backup-target-reused')
    expect(await db.profiles.count()).toBe(2)
    expect(await db.profiles.get(first.id)).toEqual(first)
    expect(await db.profiles.get(second.id)).toEqual(second)
  })

  it('rolls back replacement and deletion when backup annotations collide', async () => {
    const profile = await createProfile('botw', 'Original')
    await putAnnotation({ profileId: profile.id, pointId: 'chest:backup', status: 'complete', updatedAt: profile.updatedAt })
    const backup = await exportBackup(profile.id)
    backup.annotations.push(backup.annotations[0]!)
    await putAnnotation({ profileId: profile.id, pointId: 'chest:keep', status: 'complete', updatedAt: profile.updatedAt })
    const before = await listAnnotations(profile.id)
    await expect(restoreBackup(backup, { [profile.id]: profile.id })).rejects.toThrow()
    expect(await db.profiles.get(profile.id)).toEqual(profile)
    expect(await listAnnotations(profile.id)).toEqual(before)
  })

  it('round-trips Hero’s Path and replaces it when a different save is imported', async () => {
    const path = { segments: [{ layer: 'surface' as const, points: [[1, 2], [3, 4]] as [number, number][] }] }
    const profile = await saveProfile(snapshot(), 'path', undefined, 'normal', undefined, path)
    await db.views.put({ profileId: profile.id, categories: [], status: 'incomplete', layer: 'surface', search: '', heroPathVisible: true })
    const [restoredId] = await restoreBackup(JSON.parse(JSON.stringify(await exportBackup(profile.id))))
    expect((await db.profiles.get(restoredId!))?.heroPath).toEqual(path)
    expect((await db.views.get(restoredId!))?.heroPathVisible).toBe(true)
    await saveProfile(snapshot(), 'new save', profile.id, 'normal')
    expect((await db.profiles.get(profile.id))?.heroPath).toBeUndefined()
  })
  it('normalizes duplicated TOTK location flags in existing profiles and backups', async () => {
    const profile = await saveProfile(snapshot({ game: 'totk' }), 'TOTK')
    const legacy = {
      ...profile,
      snapshot: snapshot({
        game: 'totk',
        progress: [{ id: 'LOCATIONS_VISITED', label: 'Visited locations', done: 2, total: 362 }],
        scalars: { 3937767332: 1 },
      }),
    }
    await db.profiles.put(legacy)
    expect((await listProfiles())[0]?.snapshot?.progress).toMatchObject([{ done: 1, total: 360 }])
    const backup = await exportBackup(profile.id)
    expect(backup.profiles[0]?.snapshot?.progress).toMatchObject([{ done: 1, total: 360 }])
    const [restoredId] = await restoreBackup({ ...backup, profiles: [legacy] })
    expect((await db.profiles.get(restoredId!))?.snapshot?.progress).toMatchObject([{ done: 1, total: 360 }])
  })

  it('round-trips a manual profile and its completions without a game save', async () => {
    const profile = await createProfile('totk', 'Manual playthrough')
    await putAnnotation({ profileId: profile.id, pointId: 'chest:1', status: 'complete', updatedAt: profile.updatedAt })
    const backup = await exportBackup(profile.id)
    expect(backup.version).toBe(3)
    const [restoredId] = await restoreBackup(JSON.parse(JSON.stringify(backup)))
    expect(await db.profiles.get(restoredId!)).toMatchObject({ game: 'totk', mode: 'normal' })
    expect((await db.profiles.get(restoredId!))?.snapshot).toBeUndefined()
    expect(await listAnnotations(restoredId!)).toMatchObject([{ pointId: 'chest:1', status: 'complete', completedAt: profile.updatedAt }])
    expect(backup.imports).toEqual([])
  })

  it('preserves no-category selections and converts legacy all-category selections', async () => {
    const profile = await saveProfile(snapshot(), 'filters')
    await db.views.put({ profileId: profile.id, categories: [], status: 'all', layer: 'surface', search: '' })
    const backup = await exportBackup()
    const [emptyId] = await restoreBackup(backup)
    expect((await db.views.get(emptyId!))?.categories).toEqual([])
    const [legacyId] = await restoreBackup({ ...backup, version: 1, format: 'wilds-atlas', views: backup.views.map(view => ({ ...view, region: 'Central Tower' })) })
    const legacyView = await db.views.get(legacyId!)
    expect(legacyView?.categories).toBeNull()
    expect(legacyView).not.toHaveProperty('region')
    await db.views.update(profile.id, { categories: null })
    const [allId] = await restoreBackup(await exportBackup(profile.id))
    expect((await db.views.get(allId!))?.categories).toBeNull()
  })
  it('restores independent profiles without removed point options', async () => {
    const original = await saveProfile(snapshot(), '我的周目')
    await putAnnotation({ profileId: original.id, pointId: 'chest:1', status: 'incomplete', updatedAt: new Date().toISOString() })
    const backup = await exportBackup()
    const legacy = {
      ...backup,
      imports: [{ profileId: original.id, importedAt: original.updatedAt, filename: 'game_data.sav', fingerprint: original.snapshot?.fingerprint, initial: true, changes: [] }],
      views: [{ profileId: original.id, categories: ['chest'], status: 'shrine-chests', layer: 'surface', search: '' }],
      pins: [{ id: 'custom:old', profileId: original.id }],
      annotations: [
        { ...backup.annotations[0], ignored: true, note: '旧备注' },
        { ...backup.annotations[0], pointId: 'chest:2', status: 'unknown' },
        { ...backup.annotations[0], pointId: 'custom:old' },
      ],
    }
    const ids = await restoreBackup(legacy)
    expect(ids[0]).not.toBe(original.id)
    expect(await db.profiles.count()).toBe(2)
    expect(await db.annotations.get([ids[0]!, 'custom:old'])).toBeUndefined()
    const annotation = await db.annotations.get([ids[0]!, 'chest:1'])
    expect(annotation).toMatchObject({ status: 'incomplete' })
    expect(annotation).not.toHaveProperty('note')
    expect(annotation).not.toHaveProperty('ignored')
    expect(await db.annotations.get([ids[0]!, 'chest:2'])).toBeUndefined()
    expect(await db.views.get(ids[0]!)).toMatchObject({ categories: ['chest'], status: 'incomplete' })
    expect((await exportBackup(ids[0]!)).imports).toEqual([])
    expect(await db.profiles.get(original.id)).toEqual(original)
  })
  it('rejects invalid references before changing the database', async () => {
    await saveProfile(snapshot(), '保留这个')
    const backup = await exportBackup()
    backup.annotations.push({ profileId: 'missing', pointId: 'p', status: 'complete', discovered: undefined, updatedAt: new Date().toISOString(), completedAt: undefined })
    await expect(restoreBackup(backup)).rejects.toThrow()
    expect(await db.profiles.count()).toBe(1)
  })
  it('rolls back a restore transaction when duplicate annotation keys collide', async () => {
    const original = await saveProfile(snapshot(), '原始')
    await putAnnotation({ profileId: original.id, pointId: 'p', status: 'complete', updatedAt: new Date().toISOString() })
    const backup = await exportBackup()
    backup.annotations.push(backup.annotations[0]!)
    await expect(restoreBackup(backup)).rejects.toThrow()
    expect(await db.profiles.count()).toBe(1)
    expect(await db.annotations.count()).toBe(1)
  })
})

it('exports one profile without leaking another playthrough', async () => {
  const first = await saveProfile(snapshot(), 'first')
  const second = await saveProfile(snapshot(), 'second')
  await putAnnotation({ profileId: second.id, pointId: 'chest:1', status: 'complete', updatedAt: second.updatedAt })
  const backup = await exportBackup(first.id)
  expect(backup.profiles.map(p => p.id)).toEqual([first.id])
  expect(backup.annotations).toEqual([])
})

it('drops obsolete inventory and horse payloads when exporting older profiles', async () => {
  const profile = await saveProfile(snapshot(), 'legacy')
  const legacy = { ...profile.snapshot, items: [{ id: 'old-item' }], horses: [{ name: 'old-horse' }] }
  await db.profiles.put({ ...profile, snapshot: legacy })
  const backup = await exportBackup(profile.id)
  expect(backup.profiles[0]?.snapshot).not.toHaveProperty('items')
  expect(backup.profiles[0]?.snapshot).not.toHaveProperty('horses')
})

it('preserves discovery-only shrine records through toggling completion and portable backups', async () => {
  const profile = await createProfile('botw', 'Discovery')
  const record = { profileId: profile.id, pointId: 'shrine:Dungeon118', discovered: true, updatedAt: profile.updatedAt }
  await putAnnotation({ ...record, status: 'complete' })
  await putAnnotation({ ...record, status: undefined })
  expect(await db.annotations.get([profile.id, record.pointId])).toMatchObject({ discovered: true, status: undefined })
  const backup = await exportBackup(profile.id)
  const [restored] = await restoreBackup(JSON.parse(JSON.stringify(backup)))
  expect(await db.annotations.get([restored!, record.pointId])).toMatchObject({ discovered: true })
  expect((await db.annotations.get([restored!, record.pointId]))?.status).toBeUndefined()
})
