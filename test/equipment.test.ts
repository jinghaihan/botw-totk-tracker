import type { EquipmentDataset } from '../src/domain/equipment'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { equipmentBonusTiers, equipmentLocations, equipmentModifierKey, searchEquipment } from '../src/domain/equipment'
import { categoryIcon, explorationIcons } from '../src/games/category-icons'
import { equipmentRows } from '../src/games/equipment'
import { equipmentEnemyCategory, equipmentSourceIcon, equipmentSourceIconClasses } from '../src/games/equipment-icons'
import { mapMarkerSvg } from '../src/games/map-marker'

const data = JSON.parse(readFileSync(new URL('../public/equipment/botw.json', import.meta.url), 'utf8')) as EquipmentDataset

describe('equipment catalog and sources', () => {
  it('uses only the highest verified effect category for the selected equipment', () => {
    const item = data.items.find(item => item.id === 'Weapon_Sword_048')!
    const location = equipmentLocations(data, item, 'master').find(location => location.modifier === 'scaling')!
    const details = { item, location: { ...location, bonusTiers: { [item.id]: ['blue' as const] }, modifierOutcomes: { [item.id]: ['none' as const, 'blue' as const] } }, baseName: '' }
    expect(equipmentModifierKey(details)).toBe('modifier-blue')
    expect(equipmentBonusTiers(details)).toEqual(['blue'])
    expect(equipmentModifierKey({ ...details, location: { ...details.location, modifierOutcomes: { [item.id]: ['yellow'] } } })).toBe('modifier-yellow')
    expect(equipmentModifierKey({ ...details, location: { ...details.location, modifierOutcomes: { [item.id]: ['none', 'blue', 'yellow'] } } })).toBe('modifier-yellow')
    expect(equipmentModifierKey({ ...details, location: { ...details.location, modifierOutcomes: undefined } })).toBe('modifier-unknown')
  })

  it('keeps random basic, guaranteed advanced, and absent effects distinct', () => {
    const item = data.items.find(item => item.id === 'Weapon_Sword_048')!
    const location = equipmentLocations(data, item, 'master').find(location => location.randomBlue)!
    const details = { item, location, baseName: '' }
    expect(equipmentModifierKey(details)).toBe('modifier-blue')
    expect(equipmentBonusTiers(details)).toEqual(['blue'])
    expect(equipmentModifierKey({ ...details, location: { ...location, modifier: 'yellow', randomBlue: false, bonusTiers: undefined, modifierOutcomes: undefined } })).toBe('modifier-yellow')
    expect(equipmentModifierKey({ ...details, location: { ...location, modifier: 'none', randomBlue: false } })).toBe('modifier-none')
    expect(equipmentBonusTiers({ ...details, location: { ...location, modifier: 'none' } })).toEqual([])
  })

  it('uses the game compendium name for the Meteo Wizzrobe', () => {
    const location = data.locations.find(location => location.actor === 'Enemy_Wizzrobe_Fire_Senior')!
    expect(location.actorNames?.['zh-CN']).toBe('陨石长袍魔法师')
  })
  it('includes every source icon in the generated CSS safelist', () => {
    for (const kind of ['ground', 'chest', 'interior', 'enemy', 'shop'] as const)
      expect(equipmentSourceIconClasses).toContain(equipmentSourceIcon(kind))
  })
  it('reuses the existing chest and shop symbols and preserves EX chest identity on the map', () => {
    expect(equipmentSourceIcon('chest')).toBe(categoryIcon('botw', 'chest'))
    expect(equipmentSourceIcon('interior')).toBe(categoryIcon('botw', 'chest'))
    expect(equipmentSourceIcon('shop')).toBe(categoryIcon('botw', 'shop'))
    const original = data.locations.find(location => location.kind === 'chest')!
    const location = { ...original, actor: 'TBox_Field_Iron_NoReaction_Aoc_01' }
    const fixture = { ...data, locations: data.locations.map(entry => entry.id === location.id ? location : entry) }
    const item = data.items.find(item => item.id === location.baseItem)!
    const row = equipmentRows(fixture, item, 'master', 'zh-CN').find(row => row.point.equipmentSource?.location.id === location.id)!
    const icon = equipmentSourceIcon('chest', row.point)
    expect(icon).toBe('i-hyrule:ex-chest')
    expect(equipmentSourceIconClasses).toContain(icon)
    expect(mapMarkerSvg('botw', row.point, 'incomplete')).toContain('fill="#b28cde"')
  })
  it('reuses each supported enemy icon in the list and on the map while keeping other enemies and pickups distinct', () => {
    for (const [actor, category] of [['Enemy_Lynel_Senior', 'lynel'], ['Enemy_Giant_Bone', 'hinox'], ['Enemy_SandwormR', 'molduga']] as const) {
      expect(equipmentEnemyCategory(actor)).toBe(category)
      const location = data.locations.find(location => location.kind === 'enemy' && location.actor === actor)!
      const item = data.items.find(item => item.id === location.baseItem)!
      const row = equipmentRows(data, item, 'master', 'zh-CN').find(row => row.point.equipmentSource?.location.id === location.id)!
      expect(row.point.category).toBe(category)
      expect(equipmentSourceIcon('enemy', row.point)).toBe(categoryIcon('botw', category))
      expect(mapMarkerSvg('botw', row.point, 'incomplete')).toContain(explorationIcons.icons[category].body)
    }
    expect(equipmentEnemyCategory('Enemy_Golem_Ice')).toBe('talus')
    expect(equipmentEnemyCategory('Enemy_Wizzrobe_Fire_Senior')).toBeUndefined()
    expect(equipmentEnemyCategory('Enemy_Guardian_Mini_Junior')).toBeUndefined()
    expect(equipmentSourceIcon('enemy', { id: 'mage', category: 'location' })).toBe('i-lucide:swords')
    expect(equipmentSourceIcon('ground')).toBe('i-lucide:map-pin')
  })
  it('searches all five names and combines category filtering with normalized text', () => {
    const item = data.items.find(item => item.id === 'Weapon_Shield_030')!
    for (const name of Object.values(item.names))
      expect(searchEquipment(data.items, ` ${name} `, 'shield')).toContain(item)
    expect(searchEquipment(data.items, 'HYLIAN SHIELD', 'shield')).toContain(item)
    expect(searchEquipment(data.items, 'Hylian Shield', 'bow')).not.toContain(item)
  })

  it('keeps Master Mode sources out of normal mode without mutating data', () => {
    const item = data.items.find(item => item.id === 'Weapon_Sword_048')!
    const normal = equipmentLocations(data, item, 'normal')
    const master = equipmentLocations(data, item, 'master')
    expect(normal.every(location => !location.mode)).toBe(true)
    expect(master.length).toBeGreaterThan(normal.length)
    expect(equipmentLocations(data, item, 'unknown')).toEqual(normal)
  })

  it('distinguishes the no-modifier rod source from the random-blue enemy source', () => {
    const item = data.items.find(item => item.id === 'Weapon_Sword_048')!
    const locations = equipmentLocations(data, item, 'master')
    expect(locations.some(location => location.kind === 'ground' && location.modifier === 'none')).toBe(true)
    expect(locations.some(location => location.kind === 'enemy' && location.randomBlue)).toBe(true)
    expect(locations.some(location => location.scaling)).toBe(true)
  })

  it('anchors interior chests at the catalog entrance and retains source evidence', () => {
    const catalog = JSON.parse(readFileSync(new URL('../public/catalogs/botw.json', import.meta.url), 'utf8')) as { id: string, at?: number[] }[]
    const interior = data.locations.filter(location => location.kind === 'interior')
    expect(interior.length).toBeGreaterThan(20)
    for (const location of interior) {
      expect(location.at).toEqual(catalog.find(point => point.id === location.parent)?.at)
      expect(location.modifier).toBe('unknown')
    }
  })

  it('includes genuine armor requirements and removes the previous armor from materials', () => {
    const hood = data.items.find(item => item.id === 'Armor_001_Head')!
    expect(hood.upgrades?.map(upgrade => upgrade.defense)).toEqual([3, 5, 8, 12, 20])
    expect(hood.upgrades?.[1].materials).toContainEqual(expect.objectContaining({ id: 'Item_Enemy_00', count: 5 }))
    expect(hood.upgrades?.flatMap(upgrade => upgrade.materials).some(item => item.id.startsWith('Armor_'))).toBe(false)
  })

  it('keeps stable unique sources, local sprites and complete localized names', () => {
    const ids = new Set(data.locations.map(location => location.id))
    expect(ids.size).toBe(data.locations.length)
    for (const item of data.items) {
      expect(Object.keys(item.names).sort()).toEqual(['en-US', 'ja-JP', 'ko-KR', 'zh-CN', 'zh-TW'])
      expect(Object.values(item.names).every(Boolean)).toBe(true)
      expect(item.locations.every(id => ids.has(id))).toBe(true)
      const png = readFileSync(new URL(`../public/equipment/icons/${item.icon.sheet}.png`, import.meta.url))
      expect(png.readUInt32BE(0)).toBe(0x89504E47)
    }
  })

  it('creates browsing rows without changing catalog collection or inventing completion', () => {
    const item = data.items.find(item => item.id === 'Weapon_Shield_030')!
    const before = JSON.stringify(data)
    const rows = equipmentRows(data, item, 'master', 'zh-TW')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(row => row.point.id.startsWith('equipment:') && row.point.name === '海利亞盾')).toBe(true)
    expect(rows.every(row => row.status === 'incomplete' && row.point.equipmentSource && !row.point.rule)).toBe(true)
    expect(JSON.stringify(data)).toBe(before)
  })
})
