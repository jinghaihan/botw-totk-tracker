import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createProgressReader } from '@/domain/completion'
import { mapToWorld, worldToMap } from '@/domain/coordinates'
import { categoryProgress, filterRows, regionRemaining, resolveRows, shrineState, towerScope, trackableRows } from '@/domain/exploration'
import { chestTypes } from '@/domain/game'
import { chestType } from '@/games/chests'
import { snapshot } from './helpers/snapshot'

const view = { categories: null, status: 'all' as const, layer: 'surface' as const, search: '' }
describe('exploration filters', () => {
  it('filters TOTK legacy amiibo gear without hiding other categories', () => {
    const catalog = JSON.parse(readFileSync('public/catalogs/totk.json', 'utf8')) as CatalogPoint[]
    const rows = resolveRows(undefined, catalog, [])
    const layers = { surface: 12, sky: 0, depths: 20 }
    for (const layer of ['surface', 'sky', 'depths'] as const) {
      const filters = { ...view, layer, categories: ['chest'] }
      const all = filterRows(rows, filters, undefined, 'totk')
      const ex = filterRows(rows, { ...filters, chestTypes: ['amiibo'] }, undefined, 'totk')
      const ordinary = filterRows(rows, { ...filters, chestTypes: ['ordinary'] }, undefined, 'totk')
      expect(ex).toHaveLength(layers[layer])
      expect(ex.length + ordinary.length).toBe(all.length)
      expect(ex.every(r => !r.point.interior && r.point.amiiboChest)).toBe(true)
    }
    const mixed = filterRows(rows, { ...view, categories: ['chest', 'tower'], chestTypes: [] }, undefined, 'totk')
    expect(mixed.map(r => r.point.category)).toEqual(Array.from({ length: 15 }).fill('tower'))
  })

  it('counts the same field chests in TOTK temple details and the map', () => {
    const catalog = JSON.parse(readFileSync('public/catalogs/totk.json', 'utf8')) as CatalogPoint[]
    for (const [sage, total] of [['Wind', 10], ['Zora', 6], ['Fire', 13], ['Gerudo', 9]] as const) {
      const parent = `temple:SageOf${sage}`
      const children = catalog.filter(point => point.parentId === parent)
      expect(children).toHaveLength(total)
      expect(children.every(p => !p.interior && p.at && p.rule === 'guid')).toBe(true)
      const chest = children[0]!
      const rows = resolveRows(snapshot({ game: 'totk', guids: [chest.id.slice('chest:'.length)] }), catalog, [])
      expect(rows.find(row => row.point.id === parent)?.chests).toEqual({ opened: 1, total, complete: false })
      const visible = filterRows(rows, { ...view, layer: chest.layer!, categories: ['chest'] }, undefined, 'totk')
      expect(visible.find(row => row.point.id === chest.id)?.status).toBe('complete')
    }
  })

  it('combines every chest subtype selection with category, region, text and completion filters', () => {
    const catalog = JSON.parse(readFileSync('public/catalogs/botw.json', 'utf8')) as CatalogPoint[]
    const rows = resolveRows(undefined, catalog, [])
    const surface = rows.filter(r => r.point.category === 'chest' && !r.point.interior && r.point.layer === 'surface')
    for (let bits = 0; bits < 16; bits++) {
      const types = chestTypes.filter((_, i) => bits & (1 << i))
      const filters = { ...view, categories: ['chest'], chestTypes: types }
      const expected = surface.filter(r => types.includes(chestType('botw', r.point)))
      expect(filterRows(rows, filters)).toEqual(expected)
      expect(filterRows(rows, { ...filters, chestTypes: undefined })).toEqual(surface)
    }
    const filters = { ...view, categories: ['chest'], chestTypes: ['skull', 'collaboration'] as const }
    const tower = catalog.find(p => p.category === 'tower' && p.region === 'Hebra Tower')!
    const scoped = towerScope(rows, tower)
    const selected = filterRows(scoped, { ...filters, chestTypes: [...filters.chestTypes] })
    expect(selected.length).toBeGreaterThan(0)
    expect(selected.every(r => r.point.region === tower.region && ['skull', 'collaboration'].includes(chestType('botw', r.point)))).toBe(true)
    const complete = selected.map(r => ({ ...r, status: 'complete' as const }))
    expect(filterRows(complete, { ...view, chestTypes: ['skull', 'collaboration'], status: 'incomplete' })).toEqual([])
    expect(filterRows(selected, { ...view, chestTypes: ['collaboration'], search: 'Salvager' })).toHaveLength(1)
    const mixed = filterRows(rows, { ...view, categories: ['shrine', 'chest'], chestTypes: [] })
    expect(mixed.length).toBeGreaterThan(0)
    expect(mixed.every(r => r.point.category === 'shrine')).toBe(true)
  })

  it('uses the tower region across translations and layers while keeping unassigned points in all regions', () => {
    const tower: CatalogPoint = { id: 'tower:a', category: 'tower', name: '初始之塔', region: 'Great Plateau Tower', at: [0, 0] }
    const points: CatalogPoint[] = [
      tower,
      { id: 'one', category: 'korok', name: 'First', region: tower.region, at: [1, 1] },
      { id: 'two', category: 'korok', name: 'Second', region: tower.region, at: [2, 1] },
      { id: 'sky', category: 'korok', name: 'Island', region: tower.region, at: [2, 1], layer: 'sky' },
      { id: 'other', category: 'korok', name: 'Third', region: 'Another Tower', at: [3, 1] },
      { id: 'missing', category: 'korok', name: 'Unassigned', at: [4, 1] },
      { id: 'inside', category: 'chest', name: 'Shrine chest', region: tower.region, interior: true, at: [1, 1] },
    ]
    const rows = resolveRows(undefined, points, [{ profileId: 'a', pointId: 'two', status: 'complete', updatedAt: '' }])
    const scoped = towerScope(rows, tower)
    const filters = { ...view, categories: ['korok'], status: 'incomplete' as const }
    expect(filterRows(scoped, filters, 'other').map(row => row.point.id)).toEqual(['one'])
    expect(filterRows(scoped, { ...filters, layer: 'sky' }).map(row => row.point.id)).toEqual(['sky'])
    expect(filterRows(scoped, { ...filters, status: 'all', search: 'second' })).toMatchObject([{ point: { id: 'two' } }])
    expect(towerScope(rows)).toBe(rows)
    expect(Object.fromEntries(regionRemaining(rows, 'surface', 'korok'))).toEqual({ 'all': 3, 'Great Plateau Tower': 1, 'Another Tower': 1 })
    expect(regionRemaining(rows, 'sky', 'korok').get('all')).toBe(1)
    expect(regionRemaining(rows, 'surface', 'chest').size).toBe(0)
  })

  it('retains the active completed point until another point is selected', () => {
    const points: CatalogPoint[] = [
      { id: 'a', name: 'Active point', category: 'shrine', at: [0, 0] },
      { id: 'b', name: 'Next point', category: 'shrine', at: [1, 1] },
      { id: 'c', name: 'Earlier completed point', category: 'shrine', at: [2, 2] },
    ]
    const annotations = ['a', 'c'].map(pointId => ({ profileId: 'profile', pointId, status: 'complete' as const, updatedAt: '2026-11-30T00:00:00Z' }))
    const rows = resolveRows(undefined, points, annotations)
    const unfinished = { ...view, status: 'incomplete' as const }
    expect(filterRows(rows, unfinished).map(row => row.point.id)).toEqual(['b'])
    expect(filterRows(rows, unfinished, 'a').map(row => row.point.id)).toEqual(['a', 'b'])
    expect(filterRows(rows, unfinished, 'a')[0]?.status).toBe('complete')
    expect(filterRows(rows, view, 'a').map(row => row.point.id)).toEqual(['a', 'b', 'c'])
    expect(filterRows(rows, unfinished, 'b').map(row => row.point.id)).toEqual(['b'])
    const reverted = resolveRows(undefined, points, annotations.filter(record => record.pointId !== 'a'))
    expect(filterRows(reverted, unfinished, 'a')[0]?.status).toBe('incomplete')
    expect(filterRows(rows, { ...unfinished, categories: ['chest'] }, 'a')).toEqual([])
  })
  it('distinguishes all categories, a subset and no categories', () => {
    const rows = resolveRows(undefined, [{ id: 'a', name: 'a', category: 'shrine', at: [0, 0] }, { id: 'b', name: 'b', category: 'chest', at: [1, 1] }], [])
    expect(filterRows(rows, view)).toHaveLength(2)
    expect(filterRows(rows, { ...view, categories: ['chest'] }).map(row => row.point.id)).toEqual(['b'])
    expect(filterRows(rows, { ...view, categories: [] })).toHaveLength(0)
  })
  it('keeps a manual override distinct from automatic evidence', () => {
    const save = snapshot()
    const point: CatalogPoint = { id: 'p', name: '点位', category: 'chest', at: [0, 0], key: 'flag' }
    save.scalars[String(createProgressReader(save).hash('flag'))] = 1
    const rows = resolveRows(save, [point], [{ profileId: 'a', pointId: 'p', status: 'incomplete', updatedAt: new Date().toISOString() }])
    expect(rows[0]).toMatchObject({ automatic: 'complete', status: 'incomplete' })
    expect(filterRows(rows, { ...view, status: 'incomplete' })).toHaveLength(1)
  })
  it('shows manually tracked points until marked complete', () => {
    const lynel: CatalogPoint = { id: 'lynel:1', name: 'Lynel', category: 'lynel', at: [0, 0], rule: 'manual' }
    const shop: CatalogPoint = { id: 'shop:1', name: 'Shop', category: 'shop', at: [0, 0], rule: 'manual' }
    const unfinished = { ...view, status: 'incomplete' as const }
    const save = snapshot()
    const rows = resolveRows(save, [lynel, shop], [])
    expect(filterRows(rows, unfinished)).toMatchObject([{ point: lynel, status: 'incomplete' }, { point: shop, status: 'incomplete' }])
    const marked = resolveRows(save, [lynel, shop], [{ profileId: 'a', pointId: lynel.id, status: 'complete', updatedAt: new Date().toISOString() }])
    expect(filterRows(marked, unfinished)).toMatchObject([{ point: shop, status: 'incomplete' }])
  })
  it('only returns exterior points from the selected layer', () => {
    const points: CatalogPoint[] = [
      { id: 'a', name: 'Depths chest', category: 'chest', at: [0, 0], layer: 'depths' },
      { id: 'b', name: 'Interior chest', category: 'chest', at: [0, 0], interior: true },
      { id: 'c', name: 'Surface chest', category: 'chest', at: [0, 0] },
    ]
    const rows = resolveRows(snapshot(), points, [])
    expect(filterRows(rows, view).map(row => row.point.id)).toEqual(['c'])
    expect(filterRows(rows, { ...view, layer: 'depths' }).map(row => row.point.id)).toEqual(['a'])
    expect(rows).toHaveLength(3)
  })
  it('uses the latest manual record across alternative actors of one encounter', () => {
    const point: CatalogPoint = { id: 'lynel:site', alternateIds: ['lynel:variant'], category: 'lynel', name: 'Lynel', at: [0, 0], rule: 'manual' }
    const records = [{ profileId: 'a', pointId: 'lynel:variant', status: 'complete' as const, updatedAt: '2026-11-24T12:00:00Z', completedAt: '2026-11-24T12:00:00Z' }]
    const [completed] = resolveRows(undefined, [point], records)
    expect(completed).toMatchObject({ point: { id: 'lynel:site' }, status: 'complete', annotation: { completedAt: '2026-11-24T12:00:00Z' } })
    const [reverted] = resolveRows(undefined, [point], [...records, { profileId: 'a', pointId: 'lynel:site', status: 'incomplete', updatedAt: '2026-11-25T12:00:00Z' }])
    expect(reverted?.status).toBe('incomplete')
  })
  it('round trips world X/Z coordinates without mirroring the map', () => {
    expect(worldToMap([123, -456])).toEqual([456, 123])
    expect(mapToWorld(...worldToMap([123, -456]))).toEqual([123, -456])
  })
  it('keeps the same trackable catalog before and after importing a save, including collection records', () => {
    const points: CatalogPoint[] = [
      { id: 'location:discovery', category: 'location', name: 'Discovery', at: [0, 0], key: 10, rule: 'positive' },
      { id: 'location:label', category: 'location', name: 'Map label', at: [0, 0], rule: 'manual' },
      { id: 'armor:hood', category: 'armor', name: 'Hood', key: 11 },
    ]
    const manual = trackableRows(resolveRows(undefined, points, []))
    const imported = trackableRows(resolveRows(snapshot(), points, []))
    expect(manual.map(row => row.point.id)).toEqual(imported.map(row => row.point.id))
    expect(filterRows(manual, view).map(row => row.point.id)).toEqual(['location:discovery', 'armor:hood'])
    const marked = resolveRows(snapshot({ scalars: { 11: 1 } }), points, [{ profileId: 'a', pointId: 'armor:hood', status: 'incomplete', updatedAt: '2026-11-29T00:00:00Z' }])
    expect(categoryProgress(marked).get('armor')).toEqual({ done: 0, total: 1 })
  })
  it('tracks shrine contents individually without marking the shrine cleared', () => {
    const points: CatalogPoint[] = [
      { id: 'shrine:1', name: 'Shrine', category: 'shrine', at: [0, 0], key: 1 },
      { id: 'chest:1', name: 'Ruby', category: 'chest', interior: true, parentId: 'shrine:1', key: 2 },
      { id: 'chest:2', name: 'Opal', category: 'chest', interior: true, parentId: 'shrine:1', key: 3 },
    ]
    const save = snapshot({ scalars: { 1: 0, 2: 1, 3: 0 } })
    const annotations = [{ profileId: 'a', pointId: 'chest:2', status: 'complete' as const, updatedAt: '2026-11-29T00:00:00Z' }]
    const rows = resolveRows(save, points, annotations)
    expect(rows[0]).toMatchObject({ status: 'incomplete', chests: { opened: 2, total: 2, complete: true } })
    expect(categoryProgress(rows).has('chest')).toBe(false)
    const manualRows = resolveRows(undefined, points, annotations)
    expect(manualRows[0]?.chests).toEqual({ opened: 1, total: 2, complete: false })
  })

  it('reads a Divine Beast opening flag and keeps chest progress separate from Beast completion', () => {
    // Verified against GameData/Flag/revival_bool_data.yml in leoetlino/botw.
    const points: CatalogPoint[] = [
      { id: 'temple:Electric_Relic', name: 'Vah Naboris', category: 'temple', at: [0, 0], key: 1 },
      { id: 'chest:RemainsElectric:543487524', name: 'Ancient Gear', category: 'chest', interior: true, parentId: 'temple:Electric_Relic', key: 'MainFieldDungeon_TBox_Dungeon_Stone_543487524', rule: 'boolean' },
    ]
    const rows = resolveRows(snapshot({ scalars: { 1: 0, 1530433189: 1 } }), points, [])
    expect(rows[1]?.status).toBe('complete')
    expect(rows[0]).toMatchObject({ status: 'incomplete', chests: { opened: 1, total: 1, complete: true } })
    expect(filterRows(rows, view).map(row => row.point.id)).toEqual(['temple:Electric_Relic'])
    const corrected = resolveRows(snapshot({ scalars: { 1: 1, 1530433189: 1 } }), points, [{ profileId: 'a', pointId: points[1]!.id, status: 'incomplete', updatedAt: '2026-12-07T00:00:00Z' }])
    expect(corrected[0]).toMatchObject({ status: 'complete', chests: { opened: 0, total: 1, complete: false } })
  })
})

it('shows points as unfinished when browsing without a save', () => {
  const points: CatalogPoint[] = [{ id: 'chest:1', name: 'Chest', category: 'chest', key: 'guid:123', rule: 'guid' }]
  expect(resolveRows(undefined, points, [])).toEqual([{ point: points[0], status: 'incomplete' }])
})

it('reads TOTK shrine visits independently of clears and respects manual discovery overrides', () => {
  const save = snapshot({ game: 'totk' })
  const { hash } = createProgressReader(save)
  const points: CatalogPoint[] = ['Appear', 'Open', 'Enter', 'Clear'].map((state, index) => {
    const dungeon = `Dungeon00${index}`
    const key = `DungeonState.${dungeon}`
    save.scalars[hash(key)] = hash(state)
    save.scalars[hash(`IsVisitLocation.${dungeon}`)] = Number(state !== 'Appear')
    return { id: `shrine:${dungeon}`, category: 'shrine', name: dungeon, key, values: ['Clear'], rule: 'enum' }
  })
  const rows = resolveRows(save, points, [])
  expect(rows.map(shrineState)).toEqual(['undiscovered', 'discovered', 'discovered', 'complete'])
  expect(categoryProgress(rows).get('shrine')).toEqual({ done: 1, total: 4 })
  const overridden = resolveRows(save, points, [{ profileId: 'p', pointId: points[1]!.id, discovered: false, updatedAt: '' }])
  expect(shrineState(overridden[1]!)).toBe('undiscovered')
})

it('keeps shrine discovery separate from completion counts and chest records', () => {
  const points: CatalogPoint[] = ['a', 'b', 'c'].map(id => ({ id, name: id, category: 'shrine' }))
  const rows = resolveRows(undefined, points, [
    { profileId: 'p', pointId: 'b', discovered: true, updatedAt: '2026-12-10T00:00:00Z' },
    { profileId: 'p', pointId: 'c', status: 'complete', discovered: false, updatedAt: '2026-12-10T00:00:00Z' },
  ])
  expect(rows.map(shrineState)).toEqual(['undiscovered', 'discovered', 'complete'])
  expect(categoryProgress(rows).get('shrine')).toEqual({ done: 1, total: 3 })
})
