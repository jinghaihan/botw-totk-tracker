import type { CatalogPoint, PointAnnotation } from '@/domain/game'
import type { ZeldaNotesFlag, ZeldaNotesMapping, ZeldaNotesSnapshot } from '@/domain/zelda-notes'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createZeldaNotesSync } from '@/composables/zelda-notes-sync'
import { mapZeldaNotesProgress, zeldaNotesFlagSizes } from '@/domain/zelda-notes'
import { NotesConnectionError } from '@/domain/zelda-notes-protocol'
import { planZeldaNotesSync } from '@/domain/zelda-notes-sync'
import { loadCatalog } from '@/games/catalog'
import { loadZeldaNotesMapping } from '@/games/zelda-notes'
import { createProfile, db, listAnnotations, setProfileNotesAccount } from '@/storage/profiles'
import { applyZeldaNotesProgress } from '@/storage/zelda-notes'
import { snapshot as saveSnapshot } from './helpers/snapshot'

vi.mock('@/games/catalog', () => ({ loadCatalog: vi.fn() }))
vi.mock('@/games/zelda-notes', () => ({ loadZeldaNotesMapping: vi.fn() }))
const read = (file: string) => JSON.parse(readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8'))
const mapping = read('zelda-notes/botw.json') as ZeldaNotesMapping
const catalog = read('catalogs/botw.json') as CatalogPoint[]
function progress(values: Partial<Record<ZeldaNotesFlag, number[]>> = {}): ZeldaNotesSnapshot {
  return { schemaVersion: 1, game: 'botw', mode: 'unknown', flags: Object.fromEntries(Object.entries(values).map(([flag, bits]) => {
    const data = Array.from<number>({ length: zeldaNotesFlagSizes[flag as ZeldaNotesFlag] }).fill(0)
    for (const bit of bits) data[bit >> 3] |= 1 << (bit & 7)
    return [flag, data]
  })) }
}
async function linkedProfile() {
  const profile = await createProfile('botw', 'Master run', 'master')
  await setProfileNotesAccount(profile.id, 'account-a')
  return (await db.profiles.get(profile.id))!
}
const bridge = {
  status: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  readProgress: vi.fn(),
}
beforeEach(async () => {
  vi.clearAllMocks()
  await db.profiles.clear()
  await db.annotations.clear()
  vi.mocked(loadZeldaNotesMapping).mockResolvedValue(mapping)
  vi.mocked(loadCatalog).mockResolvedValue(catalog)
  bridge.readProgress.mockResolvedValue(progress({ hiddenKorok: [3], enemyDefeated: [0] }))
  vi.stubGlobal('window', { zeldaNotes: bridge })
})
afterEach(() => vi.unstubAllGlobals())

describe('official progress merge', () => {
  it('only replaces comparable points and removes conflicting aliases without mutating inputs', () => {
    const now = '2026-12-10T10:00:00.000Z'
    const records: PointAnnotation[] = [
      { profileId: 'p', pointId: 'old-korok', status: 'incomplete', updatedAt: '2020-01-01T00:00:00Z' },
      { profileId: 'p', pointId: 'chest:manual', status: 'complete', updatedAt: now },
    ]
    const before = structuredClone(records)
    const mapped = mapZeldaNotesProgress(progress({ hiddenKorok: [3] }), mapping, catalog)
    const points = catalog.map(point => point.id === 'korok:H01' ? { ...point, alternateIds: ['old-korok'] } : point)
    const plan = planZeldaNotesSync(mapped, points, records, 'p', now)
    expect(plan.remove).toEqual(['old-korok'])
    expect(plan.upsert.find(record => record.pointId === 'korok:H01')).toMatchObject({ status: 'complete', completedAt: now })
    expect(plan.upsert.some(record => record.pointId === 'chest:manual')).toBe(false)
    expect(records).toEqual(before)
  })

  it('preserves local saves, unrelated marks, shrines, accepted quests and other profiles', async () => {
    const profile = await linkedProfile()
    const localSave = saveSnapshot()
    await db.profiles.update(profile.id, { snapshot: localSave, heroPath: { segments: [] } })
    const quest = mapping.rows.find(row => row.flag === 'Challenge' && row.pointIds?.length)!
    const otherQuest = mapping.rows.find(row => row.flag === 'Challenge' && row.pointIds?.length && row.pointIds[0] !== quest.pointIds![0])!
    const kept = ['chest:manual', 'shrine:Dungeon118', otherQuest.pointIds![0], 'route:manual']
    const annotations = kept.map(pointId => ({ profileId: profile.id, pointId, status: 'complete' as const, updatedAt: profile.updatedAt }))
    await db.annotations.bulkPut([...annotations, { profileId: 'other', pointId: 'korok:H01', status: 'incomplete', updatedAt: profile.updatedAt }])
    const input = progress({ hiddenKorok: [3], enemyDefeated: [0], location: [], challenge: [quest.bit] })
    const syncedAt = await applyZeldaNotesProgress({ profileId: profile.id, accountId: 'account-a', mode: profile.mode, snapshot: input, mapping, catalog })
    const saved = (await db.profiles.get(profile.id))!
    expect(saved).toMatchObject({ name: profile.name, mode: 'master', snapshot: localSave, heroPath: { segments: [] }, zeldaNotesAccountId: 'account-a', zeldaNotesSyncedAt: syncedAt })
    for (const record of annotations) {
      const actual = await db.annotations.get([profile.id, record.pointId])
      if (record.pointId.startsWith('shrine:'))
        expect(actual).toMatchObject({ profileId: record.profileId, pointId: record.pointId, status: record.status, discovered: false })
      else
        expect(actual).toEqual(record)
    }
    expect(await db.annotations.get([profile.id, quest.pointIds![0]])).toMatchObject({ status: 'complete' })
    expect(await db.annotations.get(['other', 'korok:H01'])).toMatchObject({ status: 'incomplete' })
    expect(await db.annotations.get([profile.id, 'korok:H01'])).toMatchObject({ status: 'complete' })
    expect(await db.annotations.get([profile.id, 'korok:H03'])).toMatchObject({ status: 'incomplete' })
    const targets = mapping.rows.filter(row => row.flag === 'EnemyDefeated' && row.pointIds?.length)
    expect(targets).toHaveLength(84)
    for (const target of targets)
      expect(await db.annotations.get([profile.id, target.pointIds![0]])).toHaveProperty('status')
    // The official location bit cannot clear a manually checked shrine.
    expect((await listAnnotations(profile.id)).filter(record => record.pointId.startsWith('shrine:') && record.status === 'complete')).toHaveLength(1)
  })

  it('syncs shrine discovery independently while preserving manual completion and chest marks', async () => {
    const profile = await linkedProfile()
    const discovered = mapping.rows.find(row => row.pointIds?.[0] === 'shrine:Dungeon088')!
    const complete = { profileId: profile.id, pointId: 'shrine:Dungeon118', status: 'complete' as const, completedAt: profile.updatedAt, updatedAt: profile.updatedAt }
    const chest = { profileId: profile.id, pointId: 'chest:manual-shrine', status: 'complete' as const, updatedAt: profile.updatedAt }
    await db.annotations.bulkPut([complete, chest])
    await applyZeldaNotesProgress({ profileId: profile.id, accountId: 'account-a', mode: profile.mode, snapshot: progress({ location: [discovered.bit] }), mapping, catalog })
    expect(await db.annotations.get([profile.id, discovered.pointIds![0]])).toMatchObject({ discovered: true })
    expect((await db.annotations.get([profile.id, discovered.pointIds![0]]))?.status).toBeUndefined()
    expect(await db.annotations.get([profile.id, complete.pointId])).toMatchObject({ status: 'complete', discovered: false, completedAt: complete.completedAt })
    expect(await db.annotations.get([profile.id, chest.pointId])).toEqual(chest)
    // A partial snapshot without location flags must not erase discovery.
    await applyZeldaNotesProgress({ profileId: profile.id, accountId: 'account-a', mode: profile.mode, snapshot: progress({ hiddenKorok: [] }), mapping, catalog })
    expect(await db.annotations.get([profile.id, discovered.pointIds![0]])).toMatchObject({ discovered: true })
  })

  it('rejects wrong bindings, modes, deleted profiles and malformed data without writing anything', async () => {
    const profile = await linkedProfile()
    const base = { profileId: profile.id, accountId: 'account-a', mode: profile.mode, snapshot: progress({ hiddenKorok: [3] }), mapping, catalog }
    for (const patch of [
      { accountId: 'account-b' },
      { mode: 'normal' as const },
      { snapshot: { ...base.snapshot, mode: 'normal' as const } },
      { snapshot: { ...base.snapshot, flags: { hiddenKorok: [0] } } },
      { snapshot: progress() },
      { profileId: 'missing' },
    ]) {
      await expect(applyZeldaNotesProgress({ ...base, ...patch })).rejects.toMatchObject({ code: 'invalid-progress' })
      expect(await listAnnotations(profile.id)).toEqual([])
      expect(await db.profiles.get(profile.id)).toEqual(profile)
    }
  })
})

describe('sync orchestration', () => {
  it('requests the selected account, persists progress and notifies the app only after commit', async () => {
    const profile = await linkedProfile()
    const onSynced = vi.fn(async (id: string) => {
      expect(await db.profiles.get(id)).toHaveProperty('zeldaNotesSyncedAt')
      expect(await db.annotations.get([id, 'korok:H01'])).toMatchObject({ status: 'complete' })
    })
    const notes = createZeldaNotesSync({ onSynced })
    expect(await notes.syncProfile(profile.id, 'account-a')).toBe(true)
    expect(bridge.readProgress).toHaveBeenCalledWith({ accountId: 'account-a' })
    expect(loadCatalog).toHaveBeenCalledWith('botw', 'master')
    expect(onSynced).toHaveBeenCalledExactlyOnceWith(profile.id)
    expect(notes.syncedProfileId.value).toBe(profile.id)
    expect(notes.busy.value).toBe(false)
  })

  it('leaves progress and sync timestamps unchanged on a transport failure', async () => {
    const profile = await linkedProfile()
    bridge.readProgress.mockRejectedValue(new NotesConnectionError('login-required'))
    const onSynced = vi.fn()
    const notes = createZeldaNotesSync({ onSynced })
    expect(await notes.syncProfile(profile.id, 'account-a')).toBe(false)
    expect(notes.errorCode.value).toBe('login-required')
    expect(notes.syncedProfileId.value).toBeUndefined()
    expect(onSynced).not.toHaveBeenCalled()
    expect(await db.profiles.get(profile.id)).toEqual(profile)
    expect(await listAnnotations(profile.id)).toEqual([])
  })

  it('ignores a result if the profile was rebound while the request was pending and prevents duplicate syncs', async () => {
    const profile = await linkedProfile()
    let release!: (snapshot: ZeldaNotesSnapshot) => void
    bridge.readProgress.mockReturnValue(new Promise<ZeldaNotesSnapshot>((resolve) => {
      release = resolve
    }))
    const notes = createZeldaNotesSync()
    const syncing = notes.syncProfile(profile.id, 'account-a')
    await vi.waitFor(() => expect(bridge.readProgress).toHaveBeenCalledTimes(1))
    expect(await notes.syncProfile(profile.id, 'account-a')).toBe(false)
    await setProfileNotesAccount(profile.id, 'account-b')
    release(progress({ hiddenKorok: [3] }))
    expect(await syncing).toBe(false)
    expect(await listAnnotations(profile.id)).toEqual([])
    expect(await db.profiles.get(profile.id)).toMatchObject({ zeldaNotesAccountId: 'account-b' })
  })

  it('uses real account identities and removes only the selected account through the bridge', async () => {
    const accounts = [{ id: 'account-a', nickname: 'Link' }, { id: 'account-b', nickname: 'Zelda' }]
    bridge.status.mockResolvedValue({ configured: true, authenticated: true, authenticating: false, accounts })
    bridge.logout.mockResolvedValue({ configured: true, authenticated: true, authenticating: false, accounts: accounts.slice(1) })
    const notes = createZeldaNotesSync()
    await notes.refreshStatus()
    expect(notes.accountById('account-a')?.nickname).toBe('Link')
    await notes.removeAccount('account-a')
    expect(bridge.logout).toHaveBeenCalledWith({ accountId: 'account-a' })
    expect(notes.accounts.value).toEqual(accounts.slice(1))
  })
})
