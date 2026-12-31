import type { EquipmentDataset } from '@/domain/equipment'
import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveRows } from '@/domain/exploration'
import { equipmentRows } from '@/games/equipment'
import { equipmentArmorProgress, equipmentCompletionAvailable, equipmentProgressRows } from '@/games/equipment-progress'

const load = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'))
const totk = load<EquipmentDataset>('public/equipment/totk.json')
const totkCatalog = load<CatalogPoint[]>('public/catalogs/totk.json')
const tunic = totk.items.find(item => item.id === 'Armor_1043_Upper')!
const sources = equipmentRows(totk, tunic, 'normal', 'zh-CN')
const chestId = 'chest:17495534538993137805'

describe('equipment collection progress', () => {
  it('connects every armor definition to its existing collection record in both games', () => {
    for (const game of ['botw', 'totk'] as const) {
      const data = load<EquipmentDataset>(`public/equipment/${game}.json`)
      const catalog = resolveRows(undefined, load<CatalogPoint[]>(`public/catalogs/${game}.json`), [])
      const byId = new Map(catalog.map(row => [row.point.id, row]))
      for (const item of data.items.filter(item => item.kind === 'armor'))
        expect(equipmentArmorProgress(game, item.id, byId)?.point.category).toBe('armor')
    }
  })

  it('uses the exact 64-bit chest ID and shares map completion for the Archaic Tunic', () => {
    const catalog = resolveRows(undefined, totkCatalog, [{ profileId: 'test', pointId: chestId, status: 'complete', updatedAt: '2026-12-31' }])
    const [row] = equipmentProgressRows('totk', sources, catalog)
    expect(row.point.id).toBe(chestId)
    expect(row.point.key).toBe('guid:17495534538993137805')
    expect(row.status).toBe('complete')
    expect(row.annotation?.pointId).toBe(chestId)
    expect(row.point.name).toBe('残旧的外衣')
    expect(row.point.equipmentSource?.item.id).toBe(tunic.id)
    expect(equipmentCompletionAvailable(row)).toBe(true)
    expect(catalog.find(row => row.point.id === `armor:${tunic.id}`)?.status).toBe('incomplete')
  })

  it('keeps armor collection independent from its chest opening state', () => {
    const catalog = resolveRows(undefined, totkCatalog, [{ profileId: 'test', pointId: `armor:${tunic.id}`, status: 'complete', updatedAt: '2026-12-31' }])
    expect(equipmentProgressRows('totk', sources, catalog)[0].status).toBe('incomplete')
    expect(catalog.find(row => row.point.id === `armor:${tunic.id}`)?.status).toBe('complete')
  })

  it('matches BOTW overworld and shrine chests by their scoped IDs', () => {
    const data = load<EquipmentDataset>('public/equipment/botw.json')
    const catalog = resolveRows(undefined, load<CatalogPoint[]>('public/catalogs/botw.json'), [])
    for (const kind of ['chest', 'interior'] as const) {
      const location = data.locations.find(location => location.kind === kind && catalog.some(row => row.point.id === (kind === 'interior' ? `chest:${location.map}:${location.hash}` : `chest:${location.hash}`)))!
      const item = data.items.find(item => item.id === location.baseItem)!
      const rows = equipmentProgressRows('botw', equipmentRows(data, item, 'master', 'en-US'), catalog)
      const row = rows.find(row => row.point.equipmentSource?.location.id === location.id)!
      expect(equipmentCompletionAvailable(row)).toBe(true)
      expect(row.point.id).toBe(kind === 'interior' ? `chest:${location.map}:${location.hash}` : `chest:${location.hash}`)
      expect(row.point.key).toBe(catalog.find(entry => entry.point.id === row.point.id)?.point.key)
    }
  })

  it('does not create completion flags for unmatched, unsafe or repeatable sources', () => {
    const catalog = resolveRows(undefined, totkCatalog, [])
    for (const location of [{ ...sources[0].point.equipmentSource!.location, hash: '0x1' }, { ...sources[0].point.equipmentSource!.location, hash: Number(BigInt('0xf2cc9ff7c843788d')) }, { ...sources[0].point.equipmentSource!.location, kind: 'shop' as const }]) {
      const fixture = { ...sources[0], point: { ...sources[0].point, equipmentSource: { ...sources[0].point.equipmentSource!, location } } }
      const [row] = equipmentProgressRows('totk', [fixture], catalog)
      expect(row.point.id).toBe(fixture.point.id)
      expect(equipmentCompletionAvailable(row)).toBe(false)
    }
  })
})
