import { Dexie } from 'dexie'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { legacyName, migratePreferences } from '@/storage/legacy'
import { db } from '@/storage/profiles'

const profile = { id: 'p', game: 'botw', mode: 'master', name: 'Test', updatedAt: '2026-12-01T00:00:00Z', zeldaNotesAccountId: 'account', heroPath: { segments: [] } }
const records = {
  profiles: profile,
  annotations: { profileId: 'p', pointId: 'korok:P10', status: 'complete' },
  views: { profileId: 'p', search: 'P10' },
  imports: { id: 5, profileId: 'p' },
  pins: { id: 'pin', profileId: 'p' },
}

async function seedLegacy() {
  const source = new Dexie(legacyName)
  source.version(7).stores({
    profiles: '&id, name, game, mode, updatedAt',
    annotations: '[profileId+pointId], profileId, pointId',
    imports: '++id, profileId, importedAt',
    views: '&profileId',
    pins: '&id, profileId',
  })
  try {
    for (const [name, row] of Object.entries(records))
      await source.table(name).add(row)
  }
  finally {
    source.close()
  }
}

afterEach(async () => {
  vi.restoreAllMocks()
  await db.delete()
  await Dexie.delete(legacyName)
})

describe('browser storage migration', () => {
  it('copies every table before deleting the previous database', async () => {
    await seedLegacy()
    await db.open()
    expect(db.name).toBe('zelda-notes')
    for (const [name, row] of Object.entries(records))
      expect(await db.table(name).toArray()).toEqual([row])
    expect(await Dexie.exists(legacyName)).toBe(false)
  })

  it('keeps the source and retries the entire copy after a write failure', async () => {
    await seedLegacy()
    function fail() {
      throw new Error('Storage full')
    }
    db.views.hook('creating', fail)
    try {
      await expect(db.open()).rejects.toThrow('Storage full')
      expect(await Dexie.exists(legacyName)).toBe(true)
    }
    finally {
      db.views.hook('creating').unsubscribe(fail)
    }
    await db.open()
    expect(await db.profiles.toArray()).toEqual([profile])
    expect(await Dexie.exists(legacyName)).toBe(false)
  })

  it('retries cleanup without resurrecting a deleted profile', async () => {
    await seedLegacy()
    vi.spyOn(Dexie, 'delete').mockRejectedValueOnce(new Error('Cleanup failed'))
    await db.open()
    expect(await Dexie.exists(legacyName)).toBe(true)
    await db.profiles.clear()
    db.close()
    await db.open()
    expect(await db.profiles.count()).toBe(0)
    expect(await Dexie.exists(legacyName)).toBe(false)
  })

  it('moves known preferences without overwriting newer settings or removing unrelated data', () => {
    const data = new Map([[`${legacyName}:language`, 'ja-JP'], ['zelda-notes:language', 'ko-KR'], [`${legacyName}:active-profile`, 'p'], ['unrelated', 'keep']])
    migratePreferences({
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key),
    })
    expect(Object.fromEntries(data)).toEqual({ 'zelda-notes:language': 'ko-KR', 'zelda-notes:active-profile': 'p', 'unrelated': 'keep' })
  })
})
