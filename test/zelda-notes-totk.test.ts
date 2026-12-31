import type { CatalogPoint } from '@/domain/game'
import type { ZeldaNotesMapping, ZeldaNotesSnapshot } from '@/domain/zelda-notes'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { flagNames, mapZeldaNotesProgress, parseZeldaNotesSnapshot, totkFlagSizes } from '@/domain/zelda-notes'
import { readZeldaNotesPage } from '@/domain/zelda-notes-page'
import { planZeldaNotesSync } from '@/domain/zelda-notes-sync'
import { createNintendoClient, notesOrigin } from '../extensions/zelda-notes/auth'

const catalog: CatalogPoint[] = JSON.parse(readFileSync('public/catalogs/totk.json', 'utf8'))
const mapping: ZeldaNotesMapping = JSON.parse(readFileSync('public/zelda-notes/totk.json', 'utf8'))
function snapshot(fill = 0): ZeldaNotesSnapshot {
  return { game: 'totk', schemaVersion: 1, mode: 'normal', flags: Object.fromEntries(Object.entries(totkFlagSizes).map(([name, length]) => [name, Array.from<number>({ length }).fill(fill)])) }
}
function page(flags: unknown) {
  return `<script>self.__next_f.push(${JSON.stringify([1, `1:${JSON.stringify({ completeFlagType: flags })}\n`])})</script>`
}

describe('official TOTK progress', () => {
  it('selects the right game path and accepts padded transport fields without leaking extra bytes', async () => {
    const data = snapshot()
    const client = createNintendoClient('test', undefined, async (url, init) => {
      expect(url).toBe(`${notesOrigin}/totk/complete-guide`)
      expect(init?.credentials).toBe('include')
      return new Response(page({ ...data.flags, location: [...data.flags.location!, 0], playerPos: [1, 2, 3] }))
    })
    const html = await client.readPage('totk')
    expect(readZeldaNotesPage(html, 'totk')).toEqual(data)
    expect(() => readZeldaNotesPage(html, 'botw')).toThrow('invalid-progress')
    expect(() => parseZeldaNotesSnapshot({ ...data, mode: 'master' })).toThrow()
    expect(() => parseZeldaNotesSnapshot({ ...data, game: 'botw' })).toThrow()
    for (const patch of [{ korokCarry: undefined }, { location: [] }, { hiddenKorok: [1] }, { enemyDefeated: undefined }, { signboard: [0] }])
      expect(() => readZeldaNotesPage(page({ ...data.flags, ...patch }), 'totk')).toThrow('invalid-progress')
  })

  it('resolves each flag once against the expected catalog, including both types of Korok', () => {
    const rows = mapping.rows
    expect(new Set(rows.map(r => r.pointIds![0])).size).toBe(rows.length)
    expect(new Set(rows.map(r => `${r.flag}:${r.bit}`)).size).toBe(rows.length)
    const result = mapZeldaNotesProgress(snapshot(255), mapping, catalog)
    expect(result.issues).toEqual([])
    const done = catalog.filter(p => result.completion[p.id] === 'complete')
    const categories = Object.groupBy(done, p => p.category)
    for (const [category, total] of Object.entries({ 'korok': 900, 'dispenser': 30, 'cave': 197, 'tower': 15, 'lightroot': 120, 'well': 58, 'chasm': 36, 'bubbul': 147, 'addison': 81, 'old-map': 31, 'sage-will': 20, 'schema': 12, 'yiga': 34, 'voice': 240 }))
      expect(categories[category], category).toHaveLength(total)
    for (const category of ['shrine', 'chest', 'armor', 'tablet', 'tear', 'lynel', 'gloom'])
      expect(categories[category]).toBeUndefined()
    const data = snapshot()
    for (const row of rows.filter(r => r.flag === 'HiddenKorok' || r.flag === 'KorokCarry')) {
      const number = row.bit + (row.flag === 'HiddenKorok' ? 100 : 0)
      const point = categories.korok!.find(p => p.id === row.pointIds![0])
      expect(point?.guide).toContain(`Korok${String(number).padStart(4, '0')}`)
      if (row.bit === 0)
        data.flags[flagNames[row.flag]]![0] = 1
    }
    const marked = mapZeldaNotesProgress(data, mapping, catalog)
    expect(Object.keys(marked.completion).filter(id => marked.completion[id] === 'complete').sort()).toEqual(['korok:3cb982aa', 'korok:865134f7'])
  })

  it('keeps visits separate from clears, protects accepted quests and ignores unrelated marks', () => {
    const data = snapshot()
    data.flags.location![1] = 128
    data.flags.challenge![0] = 1
    const progress = mapZeldaNotesProgress(data, mapping, catalog)
    expect(progress.completion['quest:LookingForLightSpot']).toBe('complete')
    expect(progress.completion['quest:FindWhiteHorse']).toBeUndefined()
    const plan = planZeldaNotesSync(progress, catalog, [], 'p', '2026-12-31T00:00:00Z')
    expect(plan.upsert.filter(p => p.discovered)).toMatchObject([{ pointId: 'shrine:Dungeon000', status: undefined }])
    expect(plan.upsert.filter(p => p.pointId.startsWith('shrine:'))).toHaveLength(152)
    expect(plan.upsert.some(p => p.pointId.startsWith('chest:'))).toBe(false)
  })
})
