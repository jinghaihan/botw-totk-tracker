import type { MaterialDataset } from '@/domain/material'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { categoryProgress } from '@/domain/exploration'
import { materialTimeRanges, searchMaterials } from '@/domain/material'
import { materialRows } from '@/games/materials'

const data = JSON.parse(readFileSync('public/materials/botw.json', 'utf8')) as MaterialDataset
const locales = ['zh-CN', 'zh-TW', 'ja-JP', 'ko-KR', 'en-US'] as const
const carrot = data.materials.find(item => item.id === 'Item_PlantGet_Q')!

describe('material location evidence', () => {
  it('retains all 30 placed endura carrots and excludes enemy and dragon materials', () => {
    expect(carrot.locations).toHaveLength(30)
    expect(data.materials.every(item => !item.id.startsWith('Item_Enemy_') && item.id !== 'Item_Ore_J')).toBe(true)
    const locations = new Map(data.locations.map(location => [location.id, location]))
    const places = new Set(data.places.map(place => place.id))
    expect(locations.size).toBe(data.locations.length)
    for (const material of data.materials) {
      expect(material.locations.length).toBeGreaterThan(0)
      for (const id of material.locations) {
        const location = locations.get(id)!
        expect(location).toBeDefined()
        expect(places.has(location.place)).toBe(true)
        expect(location.at.every(Number.isFinite)).toBe(true)
        expect(location.actor).not.toMatch(/^Enemy_/)
      }
    }
  })

  it('identifies dynamic trout areas instead of claiming precise fixed spawns', () => {
    const trout = data.materials.find(item => item.id === 'Item_FishGet_X')!
    const rows = materialRows(data, trout, 'zh-CN')
    expect(rows).toHaveLength(2)
    expect(rows.every(row => row.point.material?.location.kind === 'area')).toBe(true)
    expect(rows.every(row => row.point.material?.location.source?.includes('/Stealthfin_Trout'))).toBe(true)
  })

  it('recognizes shop displays as purchases rather than free gathering', () => {
    const milk = data.materials.find(item => item.id === 'Item_Material_05')!
    expect(materialRows(data, milk, 'zh-CN').every(row => row.point.material?.location.kind === 'shop')).toBe(true)
    const carrots = data.materials.find(item => item.id === 'Item_PlantGet_M')!
    const rows = materialRows(data, carrots, 'zh-CN')
    expect(rows.some(row => row.point.material?.location.kind === 'shop')).toBe(true)
    expect(rows.some(row => row.point.material?.location.kind === 'gather')).toBe(true)
  })

  it('keeps gathering locations outside completion statistics', () => {
    expect(categoryProgress(materialRows(data, carrot, 'zh-CN')).size).toBe(0)
  })
})

describe('material names and sprites', () => {
  it('uses independent game names in all five languages and searches across CJK', () => {
    expect(carrot.names).toEqual({ 'zh-CN': '毅力胡萝卜', 'zh-TW': '毅力胡蘿蔔', 'ja-JP': 'ガッツニンジン', 'ko-KR': '활력당근', 'en-US': 'Endura Carrot' })
    for (const material of data.materials) {
      for (const locale of locales)
        expect(material.names[locale]?.trim()).toBeTruthy()
      expect(material.names['ko-KR']).toMatch(/\p{Script=Hangul}/u)
      expect(material.names['zh-CN']).toMatch(/\p{Script=Han}/u)
      expect(material.names['zh-TW']).toMatch(/\p{Script=Han}/u)
    }
    for (const locale of locales)
      expect(searchMaterials(data.materials, carrot.names[locale])).toContain(carrot)
    expect(searchMaterials(data.materials, 'Ｅｎｄｕｒａ Ｃａｒｒｏｔ')).toContain(carrot)
    const rows = materialRows(data, carrot, 'ko-KR')
    expect(rows.every(row => /\p{Script=Hangul}/u.test(row.point.regionLabel ?? ''))).toBe(true)
  })

  it('references transparent PNG sprites with valid frame coordinates', () => {
    for (const material of data.materials) {
      const { sheet, columns, rows, index } = material.icon
      const png = readFileSync(`public/materials/icons/${sheet}.png`)
      expect(png.subarray(1, 4).toString()).toBe('PNG')
      expect(png.readUInt32BE(16)).toBe(columns * 64)
      expect(png.readUInt32BE(20)).toBe(rows * 64)
      expect(index).toBeLessThan(columns * rows)
      expect(png.includes(Buffer.from('tRNS')) || png[25] === 6).toBe(true)
    }
  })
})

describe('verified appearance conditions', () => {
  it('converts game time divisions without turning nighttime visibility into a spawn restriction', () => {
    const firefly = data.conditions.Animal_Insect_E
    expect(materialTimeRanges(firefly.invalidTimes)).toBe('00:00–04:00 · 21:00–24:00')
    const beetle = data.conditions.Animal_Insect_AA
    expect(materialTimeRanges(beetle.invalidTimes)).toBe('00:00–07:00 · 19:00–24:00')
    expect(beetle.invalidWeathers).toContain('HeavyRain')
    expect(data.conditions.Animal_Fish_X?.invalidTimes ?? []).toEqual([])
  })
})
