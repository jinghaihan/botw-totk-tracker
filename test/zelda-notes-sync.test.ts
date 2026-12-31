import type { CatalogPoint, PointAnnotation } from '@/domain/game'
import type { ZeldaNotesFlag, ZeldaNotesMapping, ZeldaNotesSnapshot } from '@/domain/zelda-notes'
import type { ZeldaNotesSyncInput } from '@/storage/zelda-notes'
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
    const data = Array.from<number>({ length: zeldaNotesFlagSizes[flag as keyof typeof zeldaNotesFlagSizes] }).fill(0)
    for (const bit of bits) data[bit >> 3] |= 1 << (bit & 7)
    return [flag, data]
  })) }
}
async function applyKeepingLocal(input: ZeldaNotesSyncInput) {
  let result = await applyZeldaNotesProgress(input)
  if (result.state === 'conflicts')
    result = await applyZeldaNotesProgress(input, { reviewed: result.conflicts, adoptOfficial: [] })
  if (result.state !== 'synced')
    throw new Error('Unexpected additional conflicts')
  return result.syncedAt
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

describe('extension status checks', () => {
  it('shows a missing-extension hint only after manual retry and clears it on success', async () => {
    const notes = createZeldaNotesSync()
    bridge.status.mockRejectedValueOnce(new NotesConnectionError('extension-unavailable'))
    await notes.refreshStatus('initial')
    expect(notes.phase.value).toBe('missing')
    expect(notes.errorCode.value).toBeUndefined()
    bridge.status.mockRejectedValueOnce(new NotesConnectionError('extension-unavailable'))
    await notes.refreshStatus()
    expect(notes.errorCode.value).toBe('extension-unavailable')
    bridge.status.mockResolvedValueOnce({ configured: true, authenticated: false, authenticating: false, accounts: [] })
    await notes.refreshStatus()
    expect(notes.phase.value).toBe('connected')
    expect(notes.errorCode.value).toBeUndefined()
  })

  it('ignores a timeout from a check started before installation when a newer check succeeded', async () => {
    const notes = createZeldaNotesSync()
    let timeout!: (error: Error) => void
    bridge.status.mockReturnValueOnce(new Promise((_, reject) => {
      timeout = reject
    }))
    const previous = notes.refreshStatus('silent')
    bridge.status.mockResolvedValueOnce({ configured: true, authenticated: false, authenticating: false, accounts: [] })
    await notes.refreshStatus()
    timeout(new NotesConnectionError('extension-unavailable'))
    await previous
    expect(notes.phase.value).toBe('connected')
    expect(notes.checking.value).toBe(false)
  })
})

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
    const syncedAt = await applyKeepingLocal({ profileId: profile.id, accountId: 'account-a', mode: profile.mode, snapshot: input, mapping, catalog })
    const saved = (await db.profiles.get(profile.id))!
    expect(saved).toMatchObject({ name: profile.name, mode: 'master', snapshot: localSave, heroPath: { segments: [] }, zeldaNotesAccountId: 'account-a', zeldaNotesSyncedAt: syncedAt })
    for (const record of annotations) {
      const actual = await db.annotations.get([profile.id, record.pointId])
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
    await applyKeepingLocal({ profileId: profile.id, accountId: 'account-a', mode: profile.mode, snapshot: progress({ location: [discovered.bit] }), mapping, catalog })
    expect(await db.annotations.get([profile.id, discovered.pointIds![0]])).toMatchObject({ discovered: true })
    expect((await db.annotations.get([profile.id, discovered.pointIds![0]]))?.status).toBeUndefined()
    expect(await db.annotations.get([profile.id, complete.pointId])).toEqual(complete)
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

describe('conflict review', () => {
  it('compares current facts only and ignores compatible shrine and quest progress', () => {
    const negative = [
      mapping.rows.find(row => row.pointIds?.includes('korok:H01'))!,
      mapping.rows.find(row => row.flag === 'EnemyDefeated' && row.kind === 'hinox')!,
      mapping.rows.find(row => row.flag === 'PictureMemory')!,
      mapping.rows.find(row => row.flag === 'VoiceMemory')!,
      mapping.rows.find(row => row.kind === 'hatago')!,
    ]
    const foundShrine = mapping.rows.find(row => row.pointIds?.includes('shrine:Dungeon088'))!
    const missingShrine = mapping.rows.find(row => row.pointIds?.includes('shrine:Dungeon118'))!
    const quest = mapping.rows.find(row => row.flag === 'Challenge' && row.pointIds?.length)!
    const discoveredOnly = { profileId: 'p', pointId: 'shrine:Dungeon051', discovered: true, updatedAt: '2026-12-11T00:00:00Z' }
    const ids = [...negative.map(row => row.pointIds![0]), foundShrine.pointIds![0], missingShrine.pointIds![0], quest.pointIds![0], 'chest:manual']
    const records: PointAnnotation[] = ids.map(pointId => ({ profileId: 'p', pointId, status: 'complete', updatedAt: '2026-12-11T00:00:00Z' }))
    const mapped = mapZeldaNotesProgress(progress({ hiddenKorok: [], enemyDefeated: [], pictureMemory: [], voiceMemory: [], location: [foundShrine.bit], challenge: [] }), mapping, catalog)
    records.push(discoveredOnly)
    const before = structuredClone(records)
    const plan = planZeldaNotesSync(mapped, catalog, records, 'p', '2026-12-11T01:00:00Z')
    expect(plan.conflicts.map(row => row.point.id).sort()).toEqual([...negative.map(row => row.pointIds![0]), missingShrine.pointIds![0], discoveredOnly.pointId].sort())
    expect(plan.conflicts.find(row => row.point.id === missingShrine.pointIds![0])).toMatchObject({ local: 'complete', official: 'undiscovered' })
    expect(plan.conflicts.find(row => row.point.id === discoveredOnly.pointId)).toMatchObject({ local: 'discovered', official: 'undiscovered' })
    expect(plan.upsert.some(row => row.pointId === negative[0].pointIds![0])).toBe(false)
    expect(records).toEqual(before)
    const unknown = mapZeldaNotesProgress(progress({ hiddenKorok: [] }), mapping, catalog)
    const onlyShrines = records.filter(row => row.pointId.startsWith('shrine:'))
    expect(planZeldaNotesSync(unknown, catalog, onlyShrines, 'p', '2026-12-11T01:00:00Z').conflicts).toEqual([])
  })

  it('makes no writes before confirmation and applies only the selected official regressions', async () => {
    const profile = await linkedProfile()
    const records: PointAnnotation[] = ['korok:H01', 'shrine:Dungeon118', 'chest:manual'].map(pointId => ({ profileId: profile.id, pointId, status: 'complete', updatedAt: profile.updatedAt }))
    await db.annotations.bulkPut(records)
    const newKorok = mapping.rows.find(row => row.pointIds?.includes('korok:H03'))!
    const input = { profileId: profile.id, accountId: 'account-a', mode: profile.mode, snapshot: progress({ hiddenKorok: [newKorok.bit], location: [] }), mapping, catalog }
    const review = await applyZeldaNotesProgress(input)
    expect(review.state).toBe('conflicts')
    if (review.state !== 'conflicts')
      throw new Error('Expected review')
    expect(await listAnnotations(profile.id)).toEqual(expect.arrayContaining(records))
    expect(await listAnnotations(profile.id)).toHaveLength(records.length)
    expect(await db.profiles.get(profile.id)).toEqual(profile)
    const result = await applyZeldaNotesProgress(input, { reviewed: review.conflicts, adoptOfficial: ['korok:H01'] })
    expect(result.state).toBe('synced')
    expect(await db.annotations.get([profile.id, 'korok:H01'])).toMatchObject({ status: 'incomplete' })
    expect(await db.annotations.get([profile.id, 'korok:H03'])).toMatchObject({ status: 'complete' })
    expect(await db.annotations.get([profile.id, 'shrine:Dungeon118'])).toEqual(records[1])
    expect(await db.annotations.get([profile.id, 'chest:manual'])).toEqual(records[2])
  })

  it('can adopt an undiscovered shrine over imported completion without modifying the save or its chests', async () => {
    const { createProgressReader } = await import('@/domain/completion')
    const { resolveRows, shrineState } = await import('@/domain/exploration')
    const profile = await linkedProfile()
    const shrine = catalog.find(point => point.id === 'shrine:Dungeon118')!
    const snapshot = saveSnapshot()
    snapshot.scalars[String(createProgressReader(snapshot).hash(String(shrine.key)))] = 1
    await db.profiles.update(profile.id, { snapshot })
    const chest = { profileId: profile.id, pointId: 'chest:manual', status: 'complete' as const, updatedAt: profile.updatedAt }
    await db.annotations.put(chest)
    const input = { profileId: profile.id, accountId: 'account-a', mode: profile.mode, snapshot: progress({ location: [] }), mapping, catalog }
    const review = await applyZeldaNotesProgress(input)
    if (review.state !== 'conflicts')
      throw new Error('Expected review')
    expect(review.conflicts.find(row => row.point.id === shrine.id)?.local).toBe('complete')
    await applyZeldaNotesProgress(input, { reviewed: review.conflicts, adoptOfficial: [shrine.id] })
    const records = await listAnnotations(profile.id)
    expect(shrineState(resolveRows(snapshot, [shrine], records)[0])).toBe('undiscovered')
    expect((await db.profiles.get(profile.id))?.snapshot).toEqual(snapshot)
    expect(await db.annotations.get([profile.id, chest.pointId])).toEqual(chest)
  })

  it('cancels a review without changing any records or sync timestamps', async () => {
    const profile = await linkedProfile()
    const record: PointAnnotation = { profileId: profile.id, pointId: 'korok:H03', status: 'complete', updatedAt: profile.updatedAt }
    await db.annotations.put(record)
    const onSynced = vi.fn()
    const notes = createZeldaNotesSync({ onSynced })
    expect(await notes.syncProfile(profile.id, 'account-a')).toBe(false)
    expect(notes.pendingSync.value?.conflicts.map(row => row.point.id)).toEqual(['korok:H03'])
    expect(await notes.syncProfile(profile.id, 'account-a')).toBe(false)
    notes.cancelSync()
    expect(notes.pendingSync.value).toBeUndefined()
    expect(await listAnnotations(profile.id)).toEqual([record])
    expect(await db.profiles.get(profile.id)).toEqual(profile)
    expect(onSynced).not.toHaveBeenCalled()
    expect(bridge.readProgress).toHaveBeenCalledTimes(1)
  })

  it('refreshes the review if current progress changed and reuses the fetched official snapshot', async () => {
    const profile = await linkedProfile()
    const record = { profileId: profile.id, status: 'complete' as const, updatedAt: profile.updatedAt }
    await db.annotations.put({ ...record, pointId: 'korok:H03' })
    const notes = createZeldaNotesSync()
    await notes.syncProfile(profile.id, 'account-a')
    await db.annotations.put({ ...record, pointId: 'korok:H02' })
    expect(await notes.confirmSync(['korok:H03'])).toBe(false)
    expect(notes.pendingSync.value?.conflicts.map(row => row.point.id).sort()).toEqual(['korok:H02', 'korok:H03'])
    expect((await db.annotations.get([profile.id, 'korok:H03']))?.status).toBe('complete')
    expect(await db.profiles.get(profile.id)).toEqual(profile)
    expect(await notes.confirmSync([])).toBe(true)
    expect(notes.pendingSync.value).toBeUndefined()
    expect(bridge.readProgress).toHaveBeenCalledTimes(1)
    expect((await db.annotations.get([profile.id, 'korok:H03']))?.status).toBe('complete')
  })

  it('rejects confirmation after the profile is rebound', async () => {
    const profile = await linkedProfile()
    await db.annotations.put({ profileId: profile.id, pointId: 'korok:H03', status: 'complete', updatedAt: profile.updatedAt })
    const notes = createZeldaNotesSync()
    await notes.syncProfile(profile.id, 'account-a')
    await setProfileNotesAccount(profile.id, 'account-b')
    const before = await db.profiles.get(profile.id)
    expect(await notes.confirmSync(['korok:H03'])).toBe(false)
    expect(notes.errorCode.value).toBe('invalid-progress')
    expect(await db.profiles.get(profile.id)).toEqual(before)
    expect((await db.annotations.get([profile.id, 'korok:H03']))?.status).toBe('complete')
  })
})

it('preserves completed aliases until the user adopts their official regression', () => {
  const point = { ...catalog.find(point => point.id === 'korok:H01')!, alternateIds: ['legacy-korok'] }
  const records: PointAnnotation[] = [{ profileId: 'p', pointId: 'legacy-korok', status: 'complete', updatedAt: '2026-12-11T00:00:00Z' }]
  const mapped = mapZeldaNotesProgress(progress({ hiddenKorok: [] }), mapping, catalog)
  const kept = planZeldaNotesSync(mapped, [point], records, 'p', '2026-12-11T01:00:00Z')
  expect(kept.conflicts.map(row => row.point.id)).toEqual([point.id])
  expect(kept.upsert).toEqual([])
  expect(kept.remove).toEqual([])
  const adopted = planZeldaNotesSync(mapped, [point], records, 'p', '2026-12-11T01:00:00Z', { adoptOfficial: [point.id] })
  expect(adopted.remove).toEqual(['legacy-korok'])
  expect(adopted.upsert[0]).toMatchObject({ pointId: point.id, status: 'incomplete' })
})

it('finishes a keep-local sync even when its entire coverage consists of retained conflicts', async () => {
  const profile = await linkedProfile()
  const point = catalog.find(point => point.id === 'korok:H01')!
  const record: PointAnnotation = { profileId: profile.id, pointId: point.id, status: 'complete', updatedAt: profile.updatedAt }
  await db.annotations.put(record)
  const input = { profileId: profile.id, accountId: 'account-a', mode: profile.mode, snapshot: progress({ hiddenKorok: [] }), mapping, catalog: [point] }
  const review = await applyZeldaNotesProgress(input)
  if (review.state !== 'conflicts')
    throw new Error('Expected review')
  const result = await applyZeldaNotesProgress(input, { reviewed: review.conflicts, adoptOfficial: [] })
  expect(result.state).toBe('synced')
  expect(await listAnnotations(profile.id)).toEqual([record])
  expect((await db.profiles.get(profile.id))?.zeldaNotesSyncedAt).toBeTruthy()
})

it('isolates two games on one account and requires an upgraded bridge only for TOTK', async () => {
  const botw = await linkedProfile()
  const totk = await createProfile('totk', 'Sky', 'normal')
  await setProfileNotesAccount(totk.id, 'account-a')
  const notes = createZeldaNotesSync()
  const status = { configured: true, authenticated: true, authenticating: false, accounts: [{ id: 'account-a', nickname: 'Link' }] }
  bridge.status.mockResolvedValueOnce(status)
  await notes.refreshStatus()
  expect(await notes.syncProfile(totk.id, 'account-a')).toBe(false)
  expect(notes.errorCode.value).toBe('extension-outdated')
  expect(bridge.readProgress).not.toHaveBeenCalled()
  expect(await notes.syncProfile(botw.id, 'account-a')).toBe(true)
  const original = await listAnnotations(botw.id)
  bridge.status.mockResolvedValueOnce({ ...status, supportsTotk: true })
  await notes.refreshStatus()
  vi.mocked(loadCatalog).mockResolvedValue(read('catalogs/totk.json'))
  vi.mocked(loadZeldaNotesMapping).mockResolvedValue(read('zelda-notes/totk.json'))
  expect(await notes.syncProfile(totk.id, 'account-a')).toBe(false)
  expect(await listAnnotations(totk.id)).toEqual([])
  expect((await db.profiles.get(totk.id))?.zeldaNotesSyncedAt).toBeUndefined()
  const field = (length: number) => Array.from<number>({ length }).fill(0)
  bridge.readProgress.mockResolvedValueOnce({ schemaVersion: 1, game: 'totk', mode: 'normal', flags: {
    hiddenKorok: field(100),
    location: field(199),
    korokCarry: [1, ...field(12)],
    enemyDefeated: field(33),
  } })
  const local = { profileId: totk.id, pointId: 'korok:865134f7', status: 'complete' as const, updatedAt: '2026-12-31T00:00:00Z' }
  await db.annotations.put(local)
  expect(await notes.syncProfile(totk.id, 'account-a')).toBe(false)
  expect(bridge.readProgress).toHaveBeenLastCalledWith({ accountId: 'account-a', game: 'totk' })
  expect(loadZeldaNotesMapping).toHaveBeenLastCalledWith('totk')
  expect(notes.pendingSync.value).toMatchObject({ game: 'totk', conflicts: [{ point: { id: local.pointId } }] })
  expect(await listAnnotations(totk.id)).toEqual([local])
  expect(await notes.confirmSync([])).toBe(true)
  expect(await db.annotations.get([totk.id, local.pointId])).toEqual(local)
  expect(await db.annotations.get([totk.id, 'korok:3cb982aa'])).toMatchObject({ status: 'complete' })
  expect(await listAnnotations(botw.id)).toEqual(original)
})
