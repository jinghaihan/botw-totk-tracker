import type { CatalogPoint, GameId } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { categoryIcon, explorationIcons, pointIconName } from '@/games/category-icons'
import { chestType, isCollaborationChest, isExChest, isSkullChest } from '@/games/chests'
import { mapMarkerSvg } from '@/games/map-marker'
import { materialKindIcon, materialMarkerSpec } from '@/games/material-marker'

const catalog = (game: GameId): CatalogPoint[] => JSON.parse(readFileSync(`public/catalogs/${game}.json`, 'utf8'))

describe('game-asset exploration icons', () => {
  it('uses the existing shop symbol for material sources in the list and on the map', () => {
    expect(materialKindIcon('shop')).toBe(categoryIcon('botw', 'shop'))
    expect(materialMarkerSpec('shop').html).toBe(mapMarkerSvg('botw', { id: 'shop', category: 'shop', name: '' }, 'incomplete'))
  })
  it('uses the purple EX chest in both map markers and point icons', () => {
    const chests = catalog('botw').filter(point => isExChest('botw', point))
    expect(chests).toHaveLength(24)
    for (const chest of chests) {
      expect(pointIconName('botw', chest)).toBe('ex-chest')
      for (const status of ['complete', 'incomplete'] as const) {
        const marker = mapMarkerSvg('botw', chest, status)
        expect(marker).toContain('fill="#b28cde"')
        expect(marker).toContain('class="map-marker-ex"')
        expect(marker.includes('map-marker-check')).toBe(status === 'complete')
      }
    }
    expect(pointIconName('botw', { id: 'ordinary', category: 'chest' })).toBe('chest')
    expect(pointIconName('totk', chests[0]!)).toBe('chest')
    expect(categoryIcon('botw', 'chest')).toBe('i-hyrule:chest')
  })
  it('uses the purple icon without an EX label for exactly the TOTK legendary gear chests', () => {
    const gear = catalog('totk').filter(point => chestType('totk', point) === 'amiibo')
    const sets = ['the Hero', 'Time', 'the Wind', 'Twilight', 'the Sky']
    const expected = [
      ...sets.flatMap(set => [`Cap of ${set}`, `Tunic of ${set}`, `Trousers of ${set}`]),
      'Mask of Awakening',
      'Tunic of Awakening',
      'Trousers of Awakening',
      'Fierce Deity Mask',
      'Fierce Deity Armor',
      'Fierce Deity Boots',
      ...['Ruta', 'Medoh', 'Rudania', 'Naboris'].map(beast => `Vah ${beast} Divine Helm`),
      'Sheik\'s Mask',
      'Sword of the Hero',
      'Biggoron\'s Sword',
      'Fierce Deity Sword',
      'Dusk Claymore',
      'Sea-Breeze Boomerang',
      'Sea-Breeze Shield',
      'Phantom Helmet',
      'Phantom Armor',
      'Phantom Greaves',
      'Tingle\'s Hood',
      'Tingle\'s Shirt',
      'Tingle\'s Tights',
      'Midna\'s Helmet',
      'Majora\'s Mask',
      'Korok Mask',
      'Royal Guard Uniform',
      'Royal Guard Cap',
      'Royal Guard Boots',
      'Island Lobster Shirt',
      'Ravio\'s Hood',
      'Zant\'s Helmet',
      'Evil Spirit Mask',
      'Evil Spirit Armor',
      'Evil Spirit Greaves',
    ]
    expect(gear.map(point => point.name).sort()).toEqual(expected.sort())
    for (const point of gear) {
      expect(isExChest('totk', point)).toBe(false)
      expect(pointIconName('totk', point)).toBe('ex-chest')
      expect(mapMarkerSvg('totk', { ...point, name: 'Translated' }, 'complete')).toContain(explorationIcons.icons['ex-chest'].body)
      expect(isExChest('botw', point)).toBe(false)
    }
  })
  it('uses the existing chest silhouette in red only for the three collaboration chests', () => {
    const red = catalog('botw').filter(point => isCollaborationChest('botw', point))
    expect(red).toHaveLength(3)
    expect(explorationIcons.icons['collaboration-chest'].body.replace('#e58b82', 'currentColor')).toBe(explorationIcons.icons.chest.body)
    for (const point of red) {
      expect(pointIconName('botw', point)).toBe('collaboration-chest')
      expect(pointIconName('totk', point)).toBe('chest')
      expect(isExChest('botw', point)).toBe(false)
      for (const status of ['complete', 'incomplete'] as const)
        expect(mapMarkerSvg('botw', point, status)).toContain('fill="#e58b82"')
    }
    expect(catalog('botw').filter(point => point.category === 'chest' && !isCollaborationChest('botw', point)).every(point => pointIconName('botw', point) !== 'collaboration-chest')).toBe(true)
  })
  it('gives all 54 skull chests the cyan skull symbol without changing other chest types', () => {
    const skulls = catalog('botw').filter(point => isSkullChest('botw', point))
    expect(skulls).toHaveLength(54)
    for (const point of skulls) {
      expect(chestType('botw', point)).toBe('skull')
      expect(pointIconName('botw', point)).toBe('skull-chest')
      expect(pointIconName('totk', point)).toBe('chest')
      for (const status of ['complete', 'incomplete'] as const)
        expect(mapMarkerSvg('botw', point, status)).toContain('fill="#87c4c8"')
    }
    for (const point of catalog('botw').filter(point => point.category === 'chest' && !isSkullChest('botw', point)))
      expect(pointIconName('botw', point)).not.toBe('skull-chest')
  })
  it('distinguishes each Guardian variant in category filters and map markers', () => {
    for (const variant of ['stalker', 'skywatcher', 'turret', 'decayed']) {
      const category = `guardian-${variant}`
      expect(categoryIcon('botw', category)).toBe(`i-hyrule:${category}`)
      const points = catalog('botw').filter(point => point.category === category)
      expect(points.length).toBeGreaterThan(0)
      expect(points.every(point => pointIconName('botw', point) === category)).toBe(true)
    }
  })
  it('uses a different game icon for each Divine Beast and temple', () => {
    for (const [game, count] of [['botw', 5], ['totk', 5]] as const) {
      const names = catalog(game).filter(point => point.category === 'temple').map(point => pointIconName(game, point))
      expect(new Set(names).size).toBe(count)
      expect(names.every(name => Object.hasOwn(explorationIcons.icons, name))).toBe(true)
    }
    expect(pointIconName('botw', { id: 'temple:Water_Relic', category: 'temple' })).toBe('divine-elephant')
    expect(pointIconName('totk', { id: 'temple:SageOfGerudo', category: 'temple' })).toBe('lightning-temple')
  })

  it('distinguishes all 100 carry Koroks from the 800 hidden Koroks', () => {
    const koroks = catalog('totk').filter(point => point.category === 'korok')
    expect(koroks.filter(point => pointIconName('totk', point) === 'korok-carry')).toHaveLength(100)
    expect(koroks.filter(point => pointIconName('totk', point) === 'korok')).toHaveLength(800)
    expect(catalog('botw').filter(point => point.category === 'korok').every(point => pointIconName('botw', point) === 'sheikah-korok')).toBe(true)
  })

  it('uses each game’s shrine and quest markers', () => {
    expect(categoryIcon('botw', 'shrine')).toBe('i-hyrule:sheikah-shrine')
    expect(categoryIcon('totk', 'shrine')).toBe('i-hyrule:zonai-shrine')
    expect(categoryIcon('botw', 'quest')).toBe('i-hyrule:sheikah-side-quest')
    expect(categoryIcon('totk', 'quest')).toBe('i-hyrule:side-quest')
    expect(categoryIcon('botw', 'shrine-quest')).toBe('i-hyrule:sheikah-shrine-quest')
    expect(categoryIcon('totk', 'shrine-quest')).toBe('i-hyrule:shrine-quest')
  })
})

it('uses amber for discovered shrines and blue for completed shrines without changing ordinary markers', () => {
  const shrine = catalog('botw').find(point => point.category === 'shrine')!
  expect(mapMarkerSvg('botw', shrine, 'incomplete', true)).toContain('color:#e4af56')
  expect(mapMarkerSvg('botw', shrine, 'complete', false)).toContain('color:#68b9ee')
  expect(mapMarkerSvg('botw', shrine, 'incomplete')).toContain('color:#d8bd7f')
  const chest = catalog('botw').find(point => point.category === 'chest')!
  expect(mapMarkerSvg('botw', chest, 'incomplete', true)).toContain('color:#d8bd7f')
})
