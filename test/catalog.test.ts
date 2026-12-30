import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import * as CRC32 from 'crc-32'
import { describe, expect, it, vi } from 'vitest'
import { createProgressReader } from '@/domain/completion'
import { loadCatalog } from '@/games/catalog'
import { isExChest } from '@/games/chests'
import { pointGuideUrl } from '@/games/guide'
import { snapshot } from './helpers/snapshot'

const read = (game: string): CatalogPoint[] => JSON.parse(readFileSync(`public/catalogs/${game}.json`, 'utf8'))
describe('bundled catalogs', () => {
  it('includes the four overworld Guardian variants with persistent manual progress', () => {
    const guardians = read('botw').filter(point => point.id.startsWith('guardian:'))
    expect(guardians).toHaveLength(154)
    for (const [variant, count] of [['stalker', 46], ['skywatcher', 32], ['turret', 21], ['decayed', 55]] as const)
      expect(guardians.filter(point => point.category === `guardian-${variant}`)).toHaveLength(count)
    expect(guardians.every(point => point.rule === 'manual' && point.key === undefined && point.layer === 'surface' && point.region && point.at?.length === 2)).toBe(true)
    expect(guardians.find(point => point.id === 'guardian:82492342')).toMatchObject({ category: 'guardian-stalker', name: 'Guardian Stalker', at: [-361.2, -322.9], region: 'Central Tower' })
    expect(guardians.find(point => point.id === 'guardian:38462232')).toMatchObject({ category: 'guardian-turret', at: [-91.8, -935.7] })
    expect(guardians.filter(point => point.detail === 'The Champions\' Ballad')).toHaveLength(6)
    expect(new Set(guardians.map(point => point.at!.join(','))).size).toBe(154)
    expect(read('totk').some(point => point.id.startsWith('guardian:'))).toBe(false)
  })
  for (const [game, total] of [['botw', 136], ['totk', 152]] as const) {
    it(`keeps unique IDs and the complete shrine catalog for ${game}`, () => {
      const points = read(game)
      expect(new Set(points.map(p => p.id)).size).toBe(points.length)
      expect(points.filter(p => p.category === 'shrine')).toHaveLength(total)
    })
  }
  it('uses the actual BOTW quest completion flags when they differ from text IDs', () => {
    const flags = {
      'quest:tools-of-the-trade': 'GerudoMiniJewel_Finished',
      'quest:the-sheep-rustlers': 'HatenoMini_GoatThief_Finished',
      'quest:xenoblade-chronicles-2': 'bf2_collabo_Finish',
      'shrine-quest:the-perfect-drink': 'Gerudo_CarryIce_Finished',
      'shrine-quest:secret-of-the-cedars': 'HatenoMini_ThreeTree_Finished',
      'shrine-quest:a-landscape-of-a-stable': 'MtMotelMini_Landscape_Finished',
      'shrine-quest:the-ancient-rito-song': 'RitoSongMystery_Finished',
    }
    const quests = read('botw').filter(point => point.rule === 'boolean' && Object.hasOwn(flags, point.id))
    expect(Object.fromEntries(quests.map(point => [point.id, point.key]))).toEqual(flags)
  })
  it('identifies EX chest actors without confusing their contents or collaboration chests', () => {
    const chests = read('botw').filter(point => point.category === 'chest')
    const ex = chests.filter(point => isExChest('botw', point))
    expect(ex).toHaveLength(24)
    expect(ex.map(point => point.name)).toEqual(expect.arrayContaining(['Travel Medallion', 'Phantom Helmet', 'Ruby', 'Bomb Arrow x5', 'Nintendo Switch Shirt']))
    expect(chests.filter(point => String(point.key).includes('_Collabo_')).every(point => !isExChest('botw', point))).toBe(true)
    expect(chests.filter(point => point.name === 'Ruby').some(point => !isExChest('botw', point))).toBe(true)
    expect(read('totk').some(point => isExChest('totk', point))).toBe(false)
  })
  it('links resolved BOTW Koroks to distinct wiki sections and omits ambiguous assignments', () => {
    const koroks = read('botw').filter(point => point.category === 'korok')
    expect(koroks).toHaveLength(900)
    expect(koroks.filter(point => !point.guide).map(point => point.id).sort()).toEqual(['korok:L17', 'korok:L18'])
    const linked = koroks.filter(point => point.guide)
    expect(new Set(linked.map(point => point.guide)).size).toBe(898)
    for (const point of linked) {
      const url = new URL(point.guide!)
      expect(url.origin).toBe('https://www.zeldadungeon.net')
      expect(url.pathname).toMatch(/^\/wiki\/[^/]+$/)
      expect(url.hash).toMatch(/^#Seed\d{3}$/)
      expect(url.search).toBe('')
    }
    for (const [id, marker] of Object.entries({ H23: 'Seed388', X05: 'Seed356', X06: 'Seed357', X08: 'Seed788', X09: 'Seed318' }))
      expect(new URL(koroks.find(point => point.id === `korok:${id}`)!.guide!).hash).toBe(`#${marker}`)
    expect(koroks.find(point => point.id === 'korok:H23')?.guide).toBe('https://www.zeldadungeon.net/wiki/Hebra_West_Summit#Seed388')
  })
  it('bundles explicit HTTPS guides, including all eleven previously rejected TOTK colon titles', () => {
    for (const game of ['botw', 'totk']) {
      for (const point of read(game).filter(point => point.guide)) {
        expect(pointGuideUrl(point.guide), `${game}/${point.id}`).toBe(point.guide)
        const url = new URL(point.guide!)
        if (game === 'totk' && point.category === 'korok') {
          expect(point.guide).toMatch(/^https:\/\/www\.zeldadungeon\.net\/tears-of-the-kingdom-interactive-map\/\?m=Korok0[0-8]\d{2}$/)
          continue
        }
        if (point.parentId === 'temple:FinalTrial' || point.id === 'temple:FinalTrial') {
          expect(url.origin).toBe('https://zeldawiki.wiki')
          expect(url.pathname).toBe('/wiki/Final_Trial')
        }
        else {
          expect(url.origin).toBe('https://www.zeldadungeon.net')
          expect(url.pathname).toMatch(point.parentId?.startsWith('temple:') ? /^\/breath-of-the-wild-walkthrough\/vah-[a-z]+-dungeon\/$/ : /^\/wiki\//)
        }
        expect(url.search).toBe('')
      }
    }
    const totk = read('totk')
    expect(totk.filter(point => point.guide)).toHaveLength(1334)
    expect(totk.find(point => point.id === 'quest:GetSensorPlus')?.guide).toBe('https://www.zeldadungeon.net/wiki/Presenting%3A_Sensor_%2B!')
    expect(totk.find(point => point.id === 'quest:DefeatHugeEnemy_1')?.guide).toBe('https://www.zeldadungeon.net/wiki/WANTED%3A_Stone_Talus')
    expect(totk.find(point => point.id === 'temple:SageOfWind')?.guide).toBe('https://www.zeldadungeon.net/wiki/Walkthrough%3AWind_Temple_(Tears_of_the_Kingdom)')
    expect(totk.find(point => point.id === 'temple:SageOfSoul')?.guide).toBe('https://www.zeldadungeon.net/wiki/Walkthrough%3AConstruct_Factory_(Tears_of_the_Kingdom)#Seized_Construct')
  })
  it('links all 37 BOTW shops to specific shop articles or town inventory sections', () => {
    const shops = read('botw').filter(point => point.category === 'shop')
    expect(shops).toHaveLength(37)
    expect(new Set(shops.map(point => point.guide)).size).toBe(32)
    expect(shops.find(point => point.id === 'shop:ShopBougu--3631.5,-1787.3')?.guide).toBe('https://www.zeldadungeon.net/wiki/Brazen_Beak')
    expect(shops.find(point => point.id === 'shop:ShopBougu-3958.9,-1636.3')?.guide).toBe('https://www.zeldadungeon.net/wiki/Rhondson_Armor_Boutique')
    expect(shops.find(point => point.id === 'shop:ShopYadoya-3999.6,-1596')?.guide).toBe('https://www.zeldadungeon.net/wiki/Tarrey_Town_Inn')
    expect(shops.find(point => point.id === 'shop:ShopYorozu--3820,2925.9')?.guide).toBe('https://www.zeldadungeon.net/wiki/Gerudo_Town#Shopping_in_Gerudo_Town')
    expect(shops.some((point) => {
      const url = new URL(point.guide!)
      return /UMii|\/wiki\/(?:General_Store|Inn|.*_Village|.*_Town)$/.test(url.pathname) && !url.hash
    })).toBe(false)
  })
  it('separates BOTW quest articles and illusory boss sections from broad shared guides', () => {
    const botw = read('botw')
    const quests = botw.filter(point => point.category === 'main-quest')
    expect(new Set(quests.map(point => point.guide)).size).toBe(quests.length)
    expect(quests.find(point => point.id === 'quest:Find_4Relic')?.guide).toBe('https://www.zeldadungeon.net/wiki/Free_the_Divine_Beasts#Walkthrough')
    expect(quests.find(point => point.id === 'quest:Fairy')?.guide).toBe('https://www.zeldadungeon.net/wiki/Find_the_Fairy_Fountain#Walkthrough')
    for (const beast of ['Ruta', 'Medoh', 'Rudania', 'Naboris'])
      expect(quests.find(point => point.name === `Divine Beast Vah ${beast}`)?.guide).toBe(`https://www.zeldadungeon.net/wiki/Divine_Beast_Vah_${beast}_(Main_Quest)#Walkthrough`)
    const rematches = botw.filter(point => point.category === 'rematch')
    expect(rematches).toHaveLength(4)
    expect(new Set(rematches.map(point => new URL(point.guide!).hash))).toEqual(new Set([
      '#Waterblight_Ganon_at_Vah_Ruta',
      '#Windblight_Ganon_at_Vah_Medoh',
      '#Fireblight_Ganon_at_Vah_Rudania',
      '#Thunderblight_Ganon_at_Vah_Naboris',
    ]))
  })
  it('separates island and mine-cart guides while preserving the article covering all sand-seal locations', () => {
    const points = read('totk').filter(point => point.category === 'minigame')
    const dives = points.filter(point => point.id.startsWith('minigame:Dive'))
    expect(dives.map(point => point.guide)).toEqual([
      'https://www.zeldadungeon.net/wiki/Courage_Island#The_Dive_Ceremony',
      'https://www.zeldadungeon.net/wiki/Bravery_Island#The_Dive_Ceremony',
      'https://www.zeldadungeon.net/wiki/Valor_Island#The_Dive_Ceremony',
    ])
    expect(points.find(point => point.id === 'minigame:Mine-CartLand')?.guide).toBe('https://www.zeldadungeon.net/wiki/Mine-Cart_Land%3A_Open_for_Business!#Walkthrough')
    expect(points.find(point => point.id === 'minigame:Mine-CartLandExpert')?.guide).toBe('https://www.zeldadungeon.net/wiki/Mine-Cart_Land%3A_Death_Mountain#Walkthrough')
    const seals = points.filter(point => point.id.startsWith('minigame:CollecttheSand-Seal'))
    expect(seals).toHaveLength(3)
    expect(seals.every(point => point.guide === 'https://www.zeldadungeon.net/wiki/Collect_the_Sand-Seal#Tears_of_the_Kingdom')).toBe(true)
  })
  it('links all 166 TOTK shrine chests to parents and individual save flags', () => {
    const points = read('totk')
    const shrines = new Set(points.filter(p => p.category === 'shrine').map(p => p.id))
    const chests = points.filter(p => p.category === 'chest' && p.parentId && shrines.has(p.parentId))
    expect(chests).toHaveLength(166)
    expect(chests.every(p => String(p.key).startsWith('IsTreasureBoxOpen.'))).toBe(true)
  })
  it('links all 205 BOTW shrine chests to the 136 shrines and their opening flags', () => {
    const catalog = read('botw')
    const shrineIds = new Set(catalog.filter(point => point.category === 'shrine').map(point => point.id))
    const chests = catalog.filter(point => point.category === 'chest' && point.parentId && shrineIds.has(point.parentId))
    expect(chests).toHaveLength(205)
    expect(new Set(chests.map(point => point.parentId)).size).toBe(136)
    expect(chests.every(point => shrineIds.has(point.parentId!) && String(point.key).startsWith('CDungeon_TBox_'))).toBe(true)
    expect(chests.find(point => point.key === 'CDungeon_TBox_Dungeon_Stone_79753044')?.name).toBe('Cobble Crusher')
    expect(chests.some(point => point.name === 'Small Key')).toBe(true)
  })
  it('leaves unused location fields manual instead of declaring them missing', () => {
    expect(read('totk').find(p => p.key === 'IsVisitLocation.Circuit_Ichikara')?.rule).toBe('manual')
  })
  it('counts conditional BOTW Lynel actors as one encounter at each site', () => {
    const lynels = read('botw').filter(point => point.category === 'lynel')
    expect(lynels).toHaveLength(23)
    expect(lynels.filter(point => point.at?.[0] === -1146.1 && point.at[1] === 1276.3)).toHaveLength(1)
    expect(lynels.filter(point => point.at && point.at[0] > 3800 && point.at[0] < 3900 && point.at[1] > -650 && point.at[1] < -550)).toHaveLength(1)
    expect(lynels.find(point => point.id === 'lynel:4200912374')?.alternateIds).toEqual(['lynel:237760997', 'lynel:1544805954', 'lynel:1578404536'])
    expect(lynels.find(point => point.id === 'lynel:1396251553')?.alternateIds).toEqual(['lynel:2291678401'])
  })
  it('keeps the full Master Mode chest supplement independent of route visits', () => {
    const catalog = read('botw')
    const towers = new Set(catalog.filter(point => point.category === 'tower').map(point => point.region))
    const world = catalog.filter(p => p.category === 'chest' && !p.interior)
    const extra = world.filter(p => p.mode === 'master')
    expect(extra).toHaveLength(118)
    expect(world.some(p => String(p.key).includes('TBox_Field_Gamble'))).toBe(false)
    expect(world.some(p => p.id === 'chest:320668688')).toBe(true)
    expect(new Set(world.map(p => p.key)).size).toBe(world.length)
    expect(extra).toEqual(JSON.parse(readFileSync('scripts/botw-master-chests.json', 'utf8')).points)
    for (const point of extra) {
      expect(point.at).toHaveLength(2)
      expect(point.layer).toBe('surface')
      expect(point.region && towers.has(point.region)).toBe(true)
      expect(point.rule).toBe('boolean')
      expect(point.key).toMatch(/^MainField_TBox_.*_\d+$/)
      expect(point.id).toBe(`chest:${String(point.key).split('_').at(-1)}`)
    }
    const chest = extra.find(point => point.id === 'chest:3090346856')!
    expect(chest).toMatchObject({ region: 'Tabantha Tower', name: 'Swallow Bow', at: [-3509.7, -1121.2] })
    const key = CRC32.str('MainField_TBox_Field_Iron_3090346856') >>> 0
    expect(createProgressReader(snapshot({ scalars: { [key]: 1 } })).status(chest)).toBe('complete')
    expect(createProgressReader(snapshot({ scalars: { [key]: 0 } })).status(chest)).toBe('incomplete')
    expect(createProgressReader(snapshot()).status(chest)).toBeUndefined()
  })
  it('loads exclusive chests and the Great Plateau Lynel only for Master Mode', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(read('botw'))))
    try {
      const normal = await loadCatalog('botw', 'normal')
      const master = await loadCatalog('botw', 'master')
      const unspecified = await loadCatalog('botw')
      const worldChests = (points: CatalogPoint[]) => points.filter(point => point.category === 'chest' && !point.interior)
      expect(worldChests(normal)).toHaveLength(1194)
      expect(worldChests(master)).toHaveLength(1312)
      expect(worldChests(unspecified)).toEqual(worldChests(normal))
      expect(normal.some(point => point.mode === 'master')).toBe(false)
      expect(normal.filter(point => point.category === 'lynel')).toHaveLength(22)
      expect(master.filter(point => point.category === 'lynel')).toHaveLength(23)
      expect(unspecified.filter(point => point.category === 'lynel')).toHaveLength(22)
      expect(normal.find(point => point.id === 'shrine:Dungeon118')?.guide).toBe('https://www.zeldadungeon.net/wiki/To_Quomo_Shrine')
      expect(normal.some(point => point.id === 'lynel:1288562591')).toBe(false)
      expect(master.find(point => point.id === 'lynel:1288562591')?.mode).toBe('master')
      expect(master.find(point => point.id === 'lynel:1288562591')?.equipment).toEqual({ weaponType: 'two-handed', arrow: 'BombArrow_A' })
    }
    finally {
      request.mockRestore()
    }
  })
  it('bundles per-site Lynel weapons and arrows, including ordinary arrows omitted by the map index', () => {
    const botw = read('botw').filter(point => point.category === 'lynel')
    const totk = read('totk').filter(point => point.category === 'lynel')
    expect([...botw, ...totk].every(point => point.equipment)).toBe(true)
    expect(botw.find(point => point.id === 'lynel:1396251553')?.equipment).toEqual({ weaponType: 'sword-shield', arrow: 'ElectricArrow' })
    expect(botw.find(point => point.id === 'lynel:4200912374')?.equipment).toEqual({ weaponType: 'sword-shield', arrow: 'ElectricArrow' })
    expect(botw.find(point => point.id === 'lynel:1309263371')?.equipment).toEqual({ weaponType: 'spear', arrow: 'NormalArrow' })
    expect(new Set(botw.map(point => point.equipment?.arrow))).toEqual(new Set(['NormalArrow', 'IceArrow', 'FireArrow', 'ElectricArrow', 'BombArrow_A']))
    expect(totk.find(point => point.id === 'lynel:1315118613722928405')?.equipment).toEqual({ weaponType: 'spear', arrow: 'NormalArrow' })
    expect(totk.every(point => point.equipment?.arrow === 'NormalArrow')).toBe(true)
    for (const game of ['botw', 'totk']) {
      const catalog = read(game)
      const sources = JSON.parse(readFileSync('scripts/lynel-equipment.json', 'utf8')).actors[game]
      expect(new Set(catalog.filter(point => point.category === 'lynel').flatMap(point => [point.id, ...point.alternateIds ?? []])))
        .toEqual(new Set(Object.keys(sources)))
    }
  })
  it('keeps the five separate TOTK Floating Coliseum Lynels', () => {
    const lynels = read('totk').filter(point => point.category === 'lynel')
    expect(lynels).toHaveLength(34)
    expect(lynels.filter(point => point.layer === 'surface')).toHaveLength(15)
    expect(lynels.filter(point => point.layer === 'depths')).toHaveLength(19)
    expect(lynels.filter(point => point.layer === 'depths' && point.at && Math.hypot(point.at[0] + 1150, point.at[1] - 1275) < 100)).toHaveLength(5)
  })
  it('merges the Rito Village chest variants and reads either opening record', () => {
    const chests = read('totk').filter(point => point.category === 'chest' && point.alternateKeys?.length)
    expect(chests).toHaveLength(3)
    for (const chest of chests) {
      for (const key of [String(chest.key), ...chest.alternateKeys!]) {
        const reader = createProgressReader(snapshot({ game: 'totk', guids: [key.replace('guid:', '')] }))
        expect(reader.status(chest)).toBe('complete')
      }
      expect(createProgressReader(snapshot({ game: 'totk' })).status(chest)).toBe('incomplete')
    }
  })
  it('excludes unopenable chest models and preserves vertically separated chests', () => {
    const chests = read('totk').filter(point => point.category === 'chest')
    expect(chests).toHaveLength(1567)
    expect(chests.some(point => point.id === 'chest:5045140926541448911')).toBe(false)
    expect(chests.some(point => point.id === 'chest:16602421995595943199')).toBe(false)
    expect(chests.filter(point => point.at?.[0] === -230 && point.at[1] === -787)).toHaveLength(2)
  })
})
