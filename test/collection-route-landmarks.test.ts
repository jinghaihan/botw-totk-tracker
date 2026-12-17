import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveRows } from '@/domain/exploration'
import { defaultRouteLandmarkCategories, routeLandmarkCategories, routeLandmarks } from '@/games/collection-route/landmarks'
import { taksaruRouteItems } from '@/games/collection-route/taksaru'

describe('collection route landmarks', () => {
  const row = (id: string, category: string, extra: Partial<ProgressRow['point']> = {}): ProgressRow => ({
    point: { id, category, name: id, at: [10, 20], ...extra },
    status: 'incomplete',
  })

  it('offers only categories with points outside the route, in map category order', () => {
    const rows = [row('route-shrine', 'shrine'), row('route-boss', 'hinox'), row('route-chest', 'chest'), row('extra-chest', 'chest'), row('extra-shop', 'shop')]
    const routeIds = new Set(['route-shrine', 'route-boss', 'route-chest'])
    expect(routeLandmarkCategories(rows, routeIds)).toEqual(['shop', 'chest'])
    expect(routeLandmarks(rows, ['shrine', 'hinox', 'chest'], routeIds).map(row => row.point.id)).toEqual(['extra-chest'])
    expect(rows).toHaveLength(5)
    expect(defaultRouteLandmarkCategories).toEqual(['shrine', 'tower', 'village', 'stable'])
  })

  it('keeps completed extra points available for correction without changing route progress', () => {
    const complete = { ...row('extra-chest', 'chest'), status: 'complete' as const }
    const rows = [row('route-chest', 'chest'), complete]
    expect(routeLandmarks(rows, ['chest'], new Set(['route-chest']))).toEqual([complete])
    expect(rows[0].status).toBe('incomplete')
    expect(routeLandmarks(rows, [], new Set(['route-chest']))).toEqual([])
  })

  it('excludes interior, other-layer, unpositioned and non-trackable discovery records', () => {
    const rows = [row('extra', 'chest'), row('interior', 'chest', { interior: true }), row('sky', 'chest', { layer: 'sky' }), row('missing', 'chest', { at: undefined }), row('manual-location', 'location', { rule: 'manual' })]
    expect(routeLandmarkCategories(rows, new Set())).toEqual(['chest'])
    expect(routeLandmarks(rows, ['chest', 'location'], new Set()).map(row => row.point.id)).toEqual(['extra'])
  })

  it('supplements the current route without duplicating its fully covered collectibles and bosses', () => {
    const catalog: CatalogPoint[] = JSON.parse(readFileSync('public/catalogs/botw.json', 'utf8'))
    const routeIds = new Set(taksaruRouteItems().map(item => item.pointId))
    const extras = (mode: string) => {
      const rows = resolveRows(undefined, catalog.filter(point => !point.mode || point.mode === mode), [])
      const categories = routeLandmarkCategories(rows, routeIds)
      expect(categories).toHaveLength(14)
      expect(categories).toEqual(expect.arrayContaining(['chest', 'lynel', 'guardian-stalker', 'shop', 'quest']))
      expect(categories.some(category => ['shrine', 'tower', 'stable', 'korok', 'hinox', 'talus', 'molduga', 'temple'].includes(category))).toBe(false)
      const visible = routeLandmarks(rows, categories, routeIds)
      expect(visible.every(row => !routeIds.has(row.point.id))).toBe(true)
      return visible
    }
    const normal = extras('normal')
    const master = extras('master')
    expect(normal.some(row => row.point.mode === 'master')).toBe(false)
    expect(master.filter(row => row.point.category === 'chest').length - normal.filter(row => row.point.category === 'chest').length).toBe(118)
  })
})
