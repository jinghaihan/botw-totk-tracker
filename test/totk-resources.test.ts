import type { EquipmentDataset } from '@/domain/equipment'
import type { MaterialDataset } from '@/domain/material'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { totkResourceUrl } from '@/domain/coordinates'
import { searchEquipment } from '@/domain/equipment'
import { searchMaterials } from '@/domain/material'
import { equipmentRows, equipmentSourceIcon } from '@/games/equipment'
import { surfaceLandmarks } from '@/games/map-landmarks'
import { materialRows } from '@/games/materials'

const gear = JSON.parse(readFileSync('public/equipment/totk.json', 'utf8')) as EquipmentDataset
const materials = JSON.parse(readFileSync('public/materials/totk.json', 'utf8')) as MaterialDataset

describe('equipment and gathering in TOTK', () => {
  it('links unique, localized entries to their own map layers', () => {
    for (const data of [gear, materials]) {
      const ids = new Set(data.locations.map(loc => loc.id))
      const places = new Set(data.places.map(place => place.id))
      expect(ids.size).toBe(data.locations.length)
      expect(data.locations.every(location => location.layer && places.has(location.place))).toBe(true)
      for (const item of 'items' in data ? data.items : data.materials) {
        expect(Object.values(item.names).filter(Boolean)).toHaveLength(5)
        expect(new Set(item.locations).size).toBe(item.locations.length)
        expect(item.locations.every(id => ids.has(id))).toBe(true)
        expect(item.icon.index).toBeLessThan(item.icon.columns * item.icon.rows)
      }
    }
  })

  it('separates pristine weapon candidates from decayed weapons with the same name', () => {
    const items = searchEquipment(gear.items, '旅人之剑')
    expect(items.map(item => item.variant).sort()).toEqual(['decayed', 'pristine'])
    const rows = equipmentRows(gear, items.find(item => item.variant === 'pristine')!, 'normal', 'zh-CN')
    expect(rows).toHaveLength(121)
    expect(rows.every(({ point }) => point.layer === 'depths' && point.equipmentSource?.location.kind === 'ghost')).toBe(true)
    expect(items.some(item => item.requiresBreak)).toBe(false)
    expect(gear.items.find(item => item.id === 'Weapon_Sword_002')?.requiresBreak).toBe(true)
  })

  it('keeps legendary chest icons, full 64-bit IDs and shrine entrance coordinates', () => {
    const mask = gear.items.find(item => item.id === 'Armor_225_Head')!
    const { point } = equipmentRows(gear, mask, 'normal', 'zh-CN')[0]
    expect(equipmentSourceIcon('chest', point, 'totk')).toBe('i-hyrule:ex-chest')
    expect(point.at).toEqual([3430, -3298])
    expect(point.equipmentSource!.location.hash).toBe('0x0176edc5e4208fb0')
    expect(gear.locations.filter(location => location.legendaryChest)).toHaveLength(50)
    expect(gear.locations.find(location => location.hash === '0x4fe5d9be032f006d')).toMatchObject({ kind: 'interior', at: [344, 1009] })
    expect(mask.upgrades?.map(level => level.stars)).toEqual([1, 2, 3, 4])
  })

  it('resolves gathering actors, mines, and purchase locations independently', () => {
    const apple = searchMaterials(materials.materials, '苹果').find(item => item.id === 'Item_Fruit_A')!
    const rows = materialRows(materials, apple, 'zh-CN')
    const gathered = rows.filter(row => row.point.material!.location.kind === 'gather')
    expect(gathered.filter(row => row.point.layer === 'sky')).toHaveLength(211)
    expect(gathered.filter(row => row.point.layer === 'depths')).toHaveLength(3)
    expect(gathered.filter(row => row.point.layer === 'surface')).toHaveLength(1086)
    expect(rows.some(row => row.point.material!.location.kind === 'shop')).toBe(true)
    expect(totkResourceUrl(rows[0].point.at!, rows[0].point.material!.location.id)).toContain('objmap-totk.zeldamods.org')
    for (const id of ['SmokeFruit', 'BombFruit', 'ConfusionFruit', 'Item_Ore_L'])
      expect(materials.materials.find(m => m.id === id)!.locations.length).toBeGreaterThan(5000)
  })

  it('never overlays surface references on a different layer', () => {
    const rows = (['surface', 'sky', 'depths'] as const).map(layer => ({
      status: 'incomplete' as const,
      point: { id: layer, name: layer, category: 'shrine', layer, at: [1, 2] as [number, number] },
    }))
    expect(surfaceLandmarks(rows, ['shrine'])).toEqual([rows[0]])
    expect(surfaceLandmarks(rows, ['shrine'], undefined, 'sky')).toEqual([rows[1]])
    expect(surfaceLandmarks(rows, ['shrine'], undefined, 'depths')).toEqual([rows[2]])
  })
})
