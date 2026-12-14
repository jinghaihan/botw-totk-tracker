import type { CatalogPoint } from '@/domain/game'
import { Dexie } from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveRows } from '@/domain/exploration'
import { createProfile, db, deleteProfile, listAnnotations, listProfiles, putAnnotation, renameProfile, saveProfile, setProfileMode, updateProfileView } from '../src/storage/profiles'
import { snapshot } from './helpers/snapshot'

afterEach(async () => {
  await db.transaction('rw', [db.profiles, db.annotations, db.views], async () => {
    await db.profiles.clear()
    await db.annotations.clear()
    await db.views.clear()
  })
})

describe('profile isolation', () => {
  it('keeps route positions independent of map filters, annotations and other profiles', async () => {
    const a = await createProfile('botw', 'A')
    const b = await createProfile('botw', 'B')
    await Promise.all([
      updateProfileView(a.id, { routePointId: 'korok:P10' }),
      updateProfileView(a.id, { categories: ['korok'], search: 'P10' }),
      updateProfileView(b.id, { routePointId: 'korok:A07' }),
    ])
    expect(await db.views.get(a.id)).toMatchObject({ routePointId: 'korok:P10', categories: ['korok'], search: 'P10' })
    expect(await db.views.get(b.id)).toMatchObject({ routePointId: 'korok:A07', search: '' })
    expect(await listAnnotations(a.id)).toEqual([])
    await deleteProfile(a.id)
    await updateProfileView(a.id, { routePointId: 'korok:P11' })
    expect(await db.views.get(a.id)).toBeUndefined()
  })

  it('preserves earlier route marks in the shared quest records and keeps newer choices', async () => {
    await db.delete()
    const legacy = new Dexie(db.name)
    legacy.version(6).stores({
      profiles: '&id, name, game, mode, updatedAt',
      annotations: '[profileId+pointId], profileId, pointId',
      imports: '++id, profileId, importedAt',
      views: '&profileId',
      pins: '&id, profileId',
    })
    try {
      await legacy.table('profiles').put({ id: 'existing', name: 'Existing', game: 'botw', mode: 'master', updatedAt: '2026-12-07T00:00:00Z' })
      await legacy.table('annotations').bulkPut([
        { profileId: 'existing', pointId: 'route:taksaru:2:accept:quest:misko-the-great-bandit', status: 'complete', updatedAt: '2026-12-07T01:00:00Z' },
        { profileId: 'existing', pointId: 'route:taksaru:3:accept:quest:the-weapon-connoisseur', status: 'complete', updatedAt: '2026-12-07T01:00:00Z' },
        { profileId: 'existing', pointId: 'quest:the-weapon-connoisseur', status: 'incomplete', updatedAt: '2026-12-07T02:00:00Z' },
        { profileId: 'existing', pointId: 'korok:P10', status: 'complete', updatedAt: '2026-12-07T00:00:00Z' },
      ])
    }
    finally { legacy.close() }
    await db.open()
    expect((await listProfiles()).map(profile => profile.id)).toEqual(['existing'])
    expect(await listAnnotations('existing')).toEqual(expect.arrayContaining([
      expect.objectContaining({ pointId: 'quest:misko-the-great-bandit', status: 'complete' }),
      expect.objectContaining({ pointId: 'quest:the-weapon-connoisseur', status: 'incomplete' }),
      expect.objectContaining({ pointId: 'korok:P10', status: 'complete' }),
    ]))
    expect(await listAnnotations('existing')).toHaveLength(3)
  })
  it('keeps same-game playthroughs and annotations independent', async () => {
    const normal = await saveProfile(snapshot(), 'normal')
    const master = await saveProfile(snapshot(), 'master', undefined, 'master')
    await putAnnotation({ profileId: normal.id, pointId: 'chest:1', status: 'complete', updatedAt: new Date().toISOString() })
    await renameProfile(master.id, 'renamed master')
    expect(await listAnnotations(master.id)).toEqual([])
    expect((await listProfiles()).find(p => p.id === normal.id)?.name).toBe('normal')
    await deleteProfile(normal.id)
    expect(await listAnnotations(normal.id)).toEqual([])
    expect((await listProfiles()).map(p => p.id)).toEqual([master.id])
  })
  it('keeps manual progress when adding the first game save', async () => {
    const profile = await createProfile('botw', '  Manual playthrough  ', 'master')
    const annotation = { profileId: profile.id, pointId: 'chest:1', status: 'complete' as const, updatedAt: profile.updatedAt }
    await putAnnotation(annotation)
    expect(profile.name).toBe('Manual playthrough')
    expect(profile.snapshot).toBeUndefined()

    const catalog: CatalogPoint[] = [{ id: annotation.pointId, name: 'Chest', category: 'chest', key: 42 }]
    await saveProfile(snapshot(), profile.name, profile.id, 'master', catalog)
    expect(await listAnnotations(profile.id)).toEqual([{ ...annotation, completedAt: annotation.updatedAt }])
    expect(await db.profiles.get(profile.id)).toMatchObject({ mode: 'master', snapshot: expect.any(Object) })
  })

  it('replaces both readable manual states and preserves marks without save evidence', async () => {
    const catalog: CatalogPoint[] = [
      { id: 'korok:1', name: 'Korok', category: 'korok', key: 41 },
      { id: 'chest:1', alternateIds: ['chest:buried'], name: 'Chest', category: 'chest', key: 42 },
      { id: 'lynel:1', name: 'Lynel', category: 'lynel', rule: 'manual', key: 43 },
      { id: 'shrine:1', name: 'Shrine', category: 'shrine', key: 44 },
    ]
    const profile = await saveProfile(snapshot({ scalars: { 41: 0, 42: 1 } }), 'normal')
    for (const point of catalog)
      await putAnnotation({ profileId: profile.id, pointId: point.id, status: 'complete', updatedAt: profile.updatedAt })
    await putAnnotation({ profileId: profile.id, pointId: 'chest:buried', status: 'complete', updatedAt: profile.updatedAt })

    const later = snapshot({ scalars: { 41: 1, 42: 0, 43: 0 }, importedAt: '2026-01-02T00:00:00.000Z' })
    const updated = await saveProfile(later, profile.name, profile.id, 'normal', catalog)
    const annotations = await listAnnotations(profile.id)
    expect(annotations).toMatchObject([
      { pointId: 'lynel:1', completedAt: profile.updatedAt },
      { pointId: 'shrine:1', completedAt: profile.updatedAt },
    ])
    expect(resolveRows(updated.snapshot, catalog, annotations).map(row => row.status)).toEqual(['complete', 'incomplete', 'complete', 'complete'])
    expect(await db.profiles.get(profile.id)).not.toHaveProperty('completionTimes')
  })

  it('removes a manual completion timestamp when undoing the mark', async () => {
    const profile = await createProfile('botw', 'manual')
    const annotation = { profileId: profile.id, pointId: 'chest:1', updatedAt: profile.updatedAt }
    await putAnnotation({ ...annotation, status: 'complete' })
    expect(await listAnnotations(profile.id)).toMatchObject([{ completedAt: profile.updatedAt }])
    await putAnnotation(annotation)
    expect(await listAnnotations(profile.id)).toEqual([])
  })

  it('rejects a different game before overwriting a profile', async () => {
    const profile = await saveProfile(snapshot(), 'normal')
    await expect(saveProfile(snapshot({ game: 'totk' }), 'wrong', profile.id)).rejects.toThrow('error.import-game-mismatch')
    expect((await listProfiles())[0]?.snapshot?.game).toBe('botw')
  })

  it('changes the mode of manual profiles without losing marks, and rejects incompatible saves', async () => {
    const profile = await createProfile('botw', 'manual')
    expect(profile.mode).toBe('normal')
    await putAnnotation({ profileId: profile.id, pointId: 'lynel:1', status: 'complete', updatedAt: profile.updatedAt })
    await setProfileMode(profile.id, 'master')
    expect((await db.profiles.get(profile.id))?.mode).toBe('master')
    expect(await listAnnotations(profile.id)).toHaveLength(1)
    await expect(saveProfile(snapshot(), profile.name, profile.id, 'normal')).rejects.toThrow('error.import-mode-mismatch')
    await saveProfile(snapshot(), profile.name, profile.id, 'master')
    await expect(createProfile('totk', 'invalid', 'master')).rejects.toThrow('error.totk-master-mode')
  })

  for (const initialMode of ['normal', 'unknown'] as const) {
    it(`changes imported ${initialMode} profiles in both directions without replacing their data`, async () => {
      const heroPath = { segments: [{ layer: 'surface' as const, points: [[1, 2], [3, 4]] as [number, number][] }] }
      const profile = await saveProfile(snapshot({ scalars: { 123: 1 } }), 'imported', undefined, initialMode, undefined, heroPath)
      await db.profiles.update(profile.id, { updatedAt: '2020-01-01T00:00:00.000Z' })
      await putAnnotation({ profileId: profile.id, pointId: 'lynel:1288562591', status: 'complete', updatedAt: profile.updatedAt })
      const annotations = await listAnnotations(profile.id)
      const view = { profileId: profile.id, categories: ['lynel'], status: 'incomplete' as const, layer: 'surface' as const, search: '' }
      await db.views.put(view)

      await setProfileMode(profile.id, 'master')
      const master = await db.profiles.get(profile.id)
      expect(master).toMatchObject({ ...profile, mode: 'master', updatedAt: expect.any(String) })
      expect(master!.updatedAt > '2020-01-01T00:00:00.000Z').toBe(true)
      await expect(saveProfile(snapshot(), profile.name, profile.id, 'normal')).rejects.toThrow('error.import-mode-mismatch')

      await setProfileMode(profile.id, 'normal')
      expect(await db.profiles.get(profile.id)).toMatchObject({ ...profile, mode: 'normal', updatedAt: expect.any(String) })
      expect(await listAnnotations(profile.id)).toEqual(annotations)
      expect(await db.views.get(profile.id)).toEqual(view)
    })
  }

  it('rejects Master Mode for imported TOTK profiles and missing profiles', async () => {
    const profile = await saveProfile(snapshot({ game: 'totk' }), 'totk')
    await expect(setProfileMode(profile.id, 'master')).rejects.toThrow('error.totk-master-mode')
    expect(await db.profiles.get(profile.id)).toEqual(profile)
    await expect(setProfileMode('missing', 'master')).rejects.toThrow('error.profile-missing')
  })
})
