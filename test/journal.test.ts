import type { CatalogPoint, GameId, GameMode } from '@/domain/game'
import type { GalleryKind } from '@/games/journal'
import { existsSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { resolveRows } from '@/domain/exploration'
import { galleryGroups, inJournal, journalEntries, loadJournal } from '@/games/journal'

function rows(game: GameId, kind: GalleryKind, mode: GameMode) {
  const points = JSON.parse(readFileSync(`public/catalogs/${game}.json`, 'utf8')) as CatalogPoint[]
  return resolveRows(undefined, points.filter(p => p.category === kind && inJournal(p.id, game, mode)), [])
}

describe('collection journal', () => {
  beforeAll(() => {
    vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(`public${new URL(url).pathname}`, 'utf8')))
  })
  afterAll(() => vi.unstubAllGlobals())

  it.each([
    ['botw', 'armor', 107],
    ['botw', 'compendium', 394],
    ['totk', 'armor', 136],
    ['totk', 'compendium', 509],
    ['totk', 'recipe', 228],
    ['totk', 'fabric', 58],
    ['totk', 'weapon-unlock', 28],
  ] as const)('covers each %s %s flag with one localized sprite', async (game, kind, total) => {
    const records = rows(game, kind, 'master')
    const items = await loadJournal(game, kind, 'zh-CN')
    expect(items).toHaveLength(total)
    expect(new Set(items.map(item => item.id))).toEqual(new Set(records.map(row => row.point.id)))
    expect(new Set(items.map(item => item.group))).toEqual(new Set<string>(galleryGroups[kind]))
    expect(new Set(items.map(item => JSON.stringify(item.image))).size).toBe(total)
    const sprites = items.flatMap(item => [item.image, item.decayed, ...item.ingredients?.map(p => p.image) ?? []])
    for (const image of new Set(sprites.flatMap(sprite => sprite ? [sprite.backgroundImage] : []))) {
      const file = new URL(image.slice(4, -1)).pathname
      expect(existsSync(`public${file}`), file).toBe(true)
    }
    for (const locale of ['zh-CN', 'zh-TW', 'en-US', 'ja-JP', 'ko-KR'] as const) {
      const localized = await loadJournal(game, kind, locale)
      expect(localized.filter(item => !item.name || !item.description)).toEqual([])
      expect(localized.map(item => item.id)).toEqual(items.map(item => item.id))
    }
  })

  it('keeps recipe numbers in game order and indexes ingredient names', async () => {
    const meals = journalEntries(await loadJournal('totk', 'recipe', 'zh-CN'), rows('totk', 'recipe', 'normal'))
    expect(meals.every(entry => entry.ingredients?.length && entry.ingredients.every(i => i.name))).toBe(true)
    expect(meals[106]).toMatchObject({ code: '107', name: '番茄披萨', group: 'meal' })
    expect(meals[106].search).toContain('哈特诺起司')
    expect(meals[197]).toMatchObject({ code: '198', name: '水煮蛋', group: 'boiled' })
    expect(meals[223]).toMatchObject({ code: '224', name: '防滑药', group: 'elixir' })
    expect(meals[227]).toMatchObject({ code: '228', name: '妖精回力水' })
  })

  it('uses the decayed weapon flag for both icons and preserves gaps in fabric IDs', async () => {
    const pairs = journalEntries(await loadJournal('totk', 'weapon-unlock', 'zh-CN'), rows('totk', 'weapon-unlock', 'normal'))
    expect(pairs.every(item => item.decayed && item.decayed.backgroundPosition !== item.image.backgroundPosition
      && item.row.point.key === `EquipmentDeathCount.${item.id.split(':')[1]}`)).toBe(true)
    expect(pairs[0]).toMatchObject({ id: 'weapon-unlock:Weapon_Sword_112', name: '士兵之剑' })
    const fabrics = await loadJournal('totk', 'fabric', 'zh-CN')
    expect(fabrics.find(item => item.id === 'fabric:Pattern43')).toMatchObject({ name: '灭亡王族的布料', group: 'amiibo' })
    expect(fabrics.some(item => item.name.startsWith('布料图案'))).toBe(false)
  })

  it('changes compendium numbers without shifting photos or saved flags', async () => {
    const items = await loadJournal('botw', 'compendium', 'en-US')
    const master = journalEntries(items, rows('botw', 'compendium', 'master'))
    const normal = journalEntries(items, rows('botw', 'compendium', 'normal'))
    expect(normal).toHaveLength(389)
    expect(master.filter(entry => !inJournal(entry.id, 'botw', 'normal')).map(entry => entry.code)).toEqual(['097', '109', '115', '124', '129'])
    expect(master[103]).toMatchObject({ id: 'compendium:Enemy_Bokoblin_Junior', code: '104' })
    expect(normal[102]).toMatchObject({ id: master[103].id, code: '103', image: master[103].image })
    expect(normal.at(-1)).toMatchObject({ id: 'compendium:Obj_Mineral_C_01', code: '389', image: master.at(-1)!.image })
  })

  it('preserves global numbers when viewing one class and binds armor to its acquisition flag', async () => {
    const book = journalEntries(await loadJournal('totk', 'compendium', 'zh-CN'), rows('totk', 'compendium', 'normal'))
    expect(book.filter(entry => entry.group === 'treasure').at(-1)).toMatchObject({ code: '509', id: 'compendium:FldObj_HyliaWoodWell_A_02' })
    const armor = journalEntries(await loadJournal('botw', 'armor', 'en-US'), rows('botw', 'armor', 'normal'))
    expect(armor.find(entry => entry.id === 'armor:Armor_140_Lower')?.name).toBe('Snow Boots')
    expect(armor.find(entry => entry.id === 'armor:Armor_168_Head')?.name).toBe('Vah Naboris Divine Helm')
  })
})
