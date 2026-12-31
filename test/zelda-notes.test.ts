import type { CatalogPoint } from '@/domain/game'
import type { ZeldaNotesFlag, ZeldaNotesMapping, ZeldaNotesMappingRow } from '@/domain/zelda-notes'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { mapZeldaNotesProgress, parseZeldaNotesSnapshot, zeldaNotesFlagSizes } from '@/domain/zelda-notes'

const read = (file: string) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))
const mapping = read('public/zelda-notes/botw.json') as ZeldaNotesMapping
const catalog = read('public/catalogs/botw.json') as CatalogPoint[]
function snapshot(bits: Partial<Record<ZeldaNotesFlag, number[]>> = {}) {
  return {
    schemaVersion: 1,
    game: 'botw',
    flags: Object.fromEntries(Object.entries(bits).map(([flag, indices]) => {
      const bytes = new Uint8Array(zeldaNotesFlagSizes[flag as keyof typeof zeldaNotesFlagSizes])
      for (const index of indices)
        bytes[index >> 3] |= 1 << (index & 7)
      return [flag, bytes]
    })),
  }
}
const row = (uid: number) => mapping.rows.find(row => row.uid === uid)!

describe('zelda Notes data adaptation', () => {
  it('accepts decoded byte arrays and typed arrays, defaulting to unknown mode', () => {
    const parsed = parseZeldaNotesSnapshot(snapshot({ hiddenKorok: [0, 7, 8, 899] }))
    expect(parsed.mode).toBe('unknown')
    expect(parsed.flags.hiddenKorok?.slice(0, 2)).toEqual([129, 1])
    expect(parsed.flags.hiddenKorok?.[112]).toBe(8)
    expect(parseZeldaNotesSnapshot({ ...snapshot(), flags: { hiddenKorok: Array.from({ length: 116 }).fill(0) } }).flags.hiddenKorok).toHaveLength(116)
  })

  it('rejects a different game, invalid bytes and transport credentials', () => {
    expect(() => parseZeldaNotesSnapshot({ ...snapshot(), game: 'totk' })).toThrow()
    expect(() => parseZeldaNotesSnapshot({ ...snapshot(), schemaVersion: 2 })).toThrow()
    for (const byte of [-1, 256, 1.5, null, '1'])
      expect(() => parseZeldaNotesSnapshot({ ...snapshot(), flags: { location: [byte] } })).toThrow()
    expect(() => parseZeldaNotesSnapshot({ ...snapshot(), cookie: 'not-progress' })).toThrow()
    expect(() => parseZeldaNotesSnapshot({ ...snapshot(), flags: { unknown: [] } })).toThrow()
  })

  it('uses save-bit indices rather than UIDs and leaves unknown categories untouched', () => {
    const result = mapZeldaNotesProgress(snapshot({ hiddenKorok: [3] }), mapping, catalog)
    expect(result.completion['korok:H01']).toBe('complete')
    expect(result.completion['korok:H03']).toBe('incomplete')
    expect(result.completion[catalog.find(point => point.category === 'tower')!.id]).toBeUndefined()
    expect(Object.keys(result.completion).some(id => id.startsWith('chest:'))).toBe(false)
    expect(result.observations.find(point => point.uid === 847)?.value).toBe(true)
    expect(result.issues.some(issue => issue.reason === 'missing-progress')).toBe(true)
  })

  it('does not turn truncated bitsets into incomplete records', () => {
    const input = { ...snapshot(), flags: { hiddenKorok: [0] } }
    const result = mapZeldaNotesProgress(input, mapping, catalog)
    expect(result.completion).toEqual({})
    expect(result.issues).toContainEqual({ flag: 'hiddenKorok', reason: 'unexpected-flag-length' })
    expect(result.observations.filter(point => point.meaning === 'collected').every(point => point.value === undefined)).toBe(true)
  })

  it('preserves shrine visits without declaring the shrines cleared', () => {
    const result = mapZeldaNotesProgress(snapshot({ location: [24] }), mapping, catalog)
    expect(result.observations.filter(point => point.pointId === 'shrine:Dungeon118')).toEqual([
      { uid: 38, pointId: 'shrine:Dungeon118', meaning: 'visited', value: true, visible: undefined },
      { uid: 39, pointId: 'shrine:Dungeon118', meaning: 'visited', value: true, visible: undefined },
    ])
    expect(Object.keys(result.completion).some(id => id.startsWith('shrine:'))).toBe(false)
    expect(Object.keys(result.completion).some(id => id.includes('Dungeon12'))).toBe(false)
  })

  it('checks completed quests as accepted without clearing incomplete quests, and excludes global Lynel-tier flags', () => {
    const quest = mapping.rows.find(row => row.flag === 'Challenge' && row.pointIds?.length)!
    const lynel = mapping.rows.find(row => row.flag === 'EnemyDefeatedStrong' && row.pointIds)!
    const input = snapshot({ challenge: [quest.bit], enemyDefeatedStrong: [lynel.bit] })
    const result = mapZeldaNotesProgress(input, mapping, catalog)
    expect(result.observations.find(point => point.uid === quest.uid)?.value).toBe(true)
    expect(result.observations.find(point => point.uid === lynel.uid)?.meaning).toBe('enemy-type-defeated')
    expect(result.completion[quest.pointIds![0]]).toBe('complete')
    expect(Object.keys(result.completion).some(id => id.startsWith('lynel:'))).toBe(false)
    expect(mapZeldaNotesProgress(snapshot({ challenge: [] }), mapping, catalog).completion).toEqual({})
  })

  it('treats marker visibility independently of whether an item was collected', () => {
    const result = mapZeldaNotesProgress(snapshot({ hiddenKorok: [58], searchableFlag: [71] }), mapping, catalog)
    expect(result.completion['korok:H03']).toBe('complete')
    expect(result.observations.find(point => point.uid === 848)?.visible).toBe(false)
    expect(result.observations.find(point => point.uid === 849)?.visible).toBe(true)
    const unrestricted: ZeldaNotesMapping = { schemaVersion: 1, game: 'botw', rows: [{ ...row(847), visibleBit: undefined }] }
    expect(mapZeldaNotesProgress(snapshot(), unrestricted, catalog).observations[0].visible).toBe(true)
  })

  it('reports missing IDs and refuses contradictory completion assignments', () => {
    const selected: ZeldaNotesMappingRow = { ...row(847), pointIds: ['korok:H01'] }
    const custom: ZeldaNotesMapping = { schemaVersion: 1, game: 'botw', rows: [selected, { ...selected, uid: 9999, bit: 4 }, { ...selected, uid: 9998, pointIds: ['korok:missing'] }] }
    const result = mapZeldaNotesProgress(snapshot({ hiddenKorok: [3] }), custom, catalog)
    expect(result.completion['korok:H01']).toBeUndefined()
    expect(result.issues).toContainEqual({ uid: 9999, pointId: 'korok:H01', reason: 'conflicting-progress' })
    expect(result.issues).toContainEqual({ uid: 9998, pointId: 'korok:missing', reason: 'missing-catalog-point' })
  })

  it('does not infer a playthrough mode or modify input data', () => {
    const input = snapshot({ hiddenKorok: [3] })
    const before = structuredClone(input)
    const custom: ZeldaNotesMapping = { schemaVersion: 1, game: 'botw', rows: [{ ...row(847), pointIds: ['master-only'] }] }
    const points = [{ id: 'master-only', mode: 'master' as const }]
    expect(mapZeldaNotesProgress(input, custom, points).completion).toEqual({})
    expect(mapZeldaNotesProgress({ ...input, mode: 'normal' }, custom, points).completion).toEqual({})
    expect(mapZeldaNotesProgress({ ...input, mode: 'master' }, custom, points).completion['master-only']).toBe('complete')
    expect(input).toEqual(before)
  })
})

describe('official BOTW mapping evidence', () => {
  it('keeps all official markers and maps only existing stable catalog IDs', () => {
    expect(mapping.rows).toHaveLength(1725)
    expect(new Set(mapping.rows.map(row => row.uid)).size).toBe(1725)
    const ids = new Set(catalog.map(point => point.id))
    for (const entry of mapping.rows) {
      expect(entry.pointIds?.length || entry.reason).toBeTruthy()
      for (const id of entry.pointIds ?? [])
        expect(ids.has(id), `${entry.uid}: ${id}`).toBe(true)
    }
  })

  it('distinguishes alternate markers from independent collection objectives', () => {
    const koroks = mapping.rows.filter(row => row.flag === 'HiddenKorok')
    expect(koroks).toHaveLength(901)
    expect(new Set(koroks.map(row => row.bit)).size).toBe(900)
    expect(new Set(koroks.flatMap(row => row.pointIds ?? [])).size).toBe(900)
    expect(koroks.every(row => row.pointIds?.length === 1)).toBe(true)
    expect(row(848).pointIds).toEqual(row(849).pointIds)
    expect(row(848).bit).toBe(row(849).bit)
    expect(row(872)).toMatchObject({ pointIds: ['korok:R32'], method: 'reviewed-puzzle-site' })
  })

  it('covers each of the 84 medal targets with an independent per-location defeat bit', () => {
    const targets = mapping.rows.filter(row => ['hinox', 'stoneTalus', 'molduga'].includes(row.kind))
    expect(targets).toHaveLength(84)
    expect(targets.filter(row => row.kind === 'hinox')).toHaveLength(40)
    expect(targets.filter(row => row.kind === 'stoneTalus')).toHaveLength(40)
    expect(targets.filter(row => row.kind === 'molduga')).toHaveLength(4)
    expect(new Set(targets.flatMap(row => row.pointIds ?? [])).size).toBe(84)
    expect(new Set(targets.map(row => row.bit)).size).toBe(84)
    expect(targets.every(row => row.flag === 'EnemyDefeated' && row.completionCompatible && row.meaning === 'defeated')).toBe(true)
    const result = mapZeldaNotesProgress(snapshot({ enemyDefeated: [targets[0].bit] }), mapping, catalog)
    expect(Object.values(result.completion).filter(status => status === 'complete')).toHaveLength(1)
    expect(Object.values(result.completion).filter(status => status === 'incomplete')).toHaveLength(83)
  })

  it('retains the complete game-object evidence for all thirteen reviewed navigation offsets', () => {
    const reviews = read('scripts/zelda-notes/botw-site-reviews.json')
    expect(reviews.sites).toHaveLength(13)
    const ids = new Set<string>()
    for (const site of reviews.sites) {
      expect(row(site.uid)).toMatchObject({ pointIds: [site.pointId], bit: site.bit, method: 'reviewed-puzzle-site' })
      expect(site.note.length).toBeGreaterThan(40)
      const rewards = site.nodes.filter((node: { actor: string }) => /^Npc_HiddenKorok(?:Fly|Ground)$/.test(node.actor))
      expect(rewards).toHaveLength(1)
      expect(rewards[0].hash).toBe(site.rewardActor)
      expect(catalog.find(point => point.id === site.pointId)?.key).toMatch(new RegExp(`_${site.rewardActor}$`))
      ids.add(site.pointId)
    }
    expect(ids.size).toBe(13)
    expect(row(1051).pointIds).toEqual(['korok:W08'])
    expect(row(1250).pointIds).toEqual(['korok:X22'])
    expect(row(1301).pointIds).toEqual(['korok:L50'])
  })

  it('resolves flower-order devices through explicit game actor links', () => {
    expect(row(870)).toMatchObject({ pointIds: ['korok:T36'], method: 'actor-link' })
    expect(row(1702)).toMatchObject({ pointIds: ['korok:A17'], method: 'actor-link' })
    expect(row(1370)).toMatchObject({ pointIds: ['korok:L17'], bit: 522, method: 'actor-link' })
    expect(row(1372)).toMatchObject({ pointIds: ['korok:L18'], bit: 521, method: 'actor-link' })
    expect(row(1217).pointIds).toEqual(['korok:X06'])
    expect(row(1221).pointIds).toEqual(['korok:X05'])
  })

  it('does not map every generic fountain label to the same game location', () => {
    expect(row(324).pointIds).toEqual(['location:Location_WeaponCureSpring'])
    for (const uid of [232, 238, 354])
      expect(row(uid).pointIds).toBeUndefined()
    expect(row(207).pointIds).toBeUndefined()
  })

  it('maps shrines by game identifier, quests by localized IDs and all voice memories', () => {
    const shrines = mapping.rows.filter(row => row.kind === 'dungeon')
    expect(new Set(shrines.flatMap(row => row.pointIds ?? [])).size).toBe(120)
    expect(shrines.every(row => row.method === 'identifier' && !row.completionCompatible)).toBe(true)
    const quests = mapping.rows.filter(row => row.flag === 'Challenge')
    expect(new Set(quests.flatMap(row => row.pointIds ?? [])).size).toBe(132)
    expect(quests.every(row => row.method === 'localized-identifier' && !row.completionCompatible)).toBe(true)
    expect(mapping.rows.filter(row => row.flag === 'VoiceMemory' && row.pointIds)).toHaveLength(125)
  })

  it('contains no account snapshots or credentials', () => {
    const source = read('scripts/zelda-notes/botw-places.json')
    for (const place of source) {
      const { visibleBit, ...required } = place
      expect(Object.keys(required).sort()).toEqual(['at', 'bit', 'flag', 'kind', 'label', 'uid'].sort())
      expect(visibleBit === undefined || Number.isInteger(visibleBit)).toBe(true)
      expect(place).not.toHaveProperty('completed')
    }
    expect(JSON.stringify(mapping)).not.toMatch(/a5_token|session_token|nplnUserId|lastUpdatedAt/)
  })
})

it('loads the validated static mapping lazily', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => JSON.stringify(mapping) })
  vi.stubGlobal('fetch', fetch)
  try {
    const { loadZeldaNotesMapping } = await import('@/games/zelda-notes')
    const result = await loadZeldaNotesMapping()
    expect(result.rows).toHaveLength(1725)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await loadZeldaNotesMapping()).toBe(result)
    await expect(loadZeldaNotesMapping('totk')).rejects.toThrow('Incompatible Zelda Notes mapping')
    fetch.mockResolvedValueOnce({ ok: true, text: async () => JSON.stringify(read('public/zelda-notes/totk.json')) })
    const totk = await loadZeldaNotesMapping('totk')
    expect(totk.game).toBe('totk')
    expect(await loadZeldaNotesMapping('totk')).toBe(totk)
    expect(await loadZeldaNotesMapping('botw')).toBe(result)
    expect(fetch).toHaveBeenCalledTimes(3)
  }
  finally {
    vi.unstubAllGlobals()
  }
})
