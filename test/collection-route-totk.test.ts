import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveRows } from '@/domain/exploration'
import { routeApproachGeometry } from '@/games/collection-route/geometry'
import { routeLandmarks } from '@/games/collection-route/landmarks'
import { routeLayerIndices, routeLayerLegs } from '@/games/collection-route/layers'
import { routeDirectory, routeObjectives, routeResumeIndex } from '@/games/collection-route/objectives'
import { totkRoute, totkRouteCatalog } from '@/games/collection-route/totk'

const catalog: (CatalogPoint & { seeds?: number })[] = JSON.parse(readFileSync('public/catalogs/totk.json', 'utf8'))
const evidence = JSON.parse(readFileSync('scripts/totk-taksaru-evidence.json', 'utf8'))
const objectives = routeObjectives(totkRoute.items, totkRouteCatalog(catalog))
const points = objectives.map(item => item.point)
const byId = new Map(catalog.map(point => [point.id, point]))

describe('taksaru collection route for TOTK', () => {
  it('keeps catalog IDs and source evidence across all fifteen chapters', () => {
    expect(points).toHaveLength(totkRoute.items.length)
    expect(new Set(points.map(point => point.id)).size).toBe(points.length)
    expect(points.every(point => point.at?.every(Number.isFinite))).toBe(true)
    expect(totkRoute.chapters.map(chapter => chapter.id)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1))
    expect(totkRoute.items.map(({ pointId, chapter, reference }) => ({ pointId, chapter, reference })))
      .toEqual(evidence.matches.map(({ pointId, chapter, reference }: { pointId: string, chapter: number, reference: string }) => ({ pointId, chapter, reference })))
    for (let i = 1; i < totkRoute.items.length; i++) {
      const a = totkRoute.items[i - 1]
      const b = totkRoute.items[i]
      expect(b.chapter).toBeGreaterThanOrEqual(a.chapter)
      if (a.chapter === b.chapter)
        expect(Number(b.reference.split(':')[1])).toBeGreaterThanOrEqual(Number(a.reference.split(':')[1]))
    }
  })

  it('covers the core collections without changing any catalog completion IDs', () => {
    for (const category of ['korok', 'shrine', 'lightroot', 'cave', 'bubbul', 'well', 'addison', 'sage-will', 'tear', 'tablet']) {
      expect(new Set(points.filter(point => point.category === category).map(point => point.id)))
        .toEqual(new Set(catalog.filter(point => point.category === category).map(point => point.id)))
    }
    expect(points.filter(point => point.category === 'korok').reduce((sum, point) => sum + (byId.get(point.id)?.seeds ?? 1), 0)).toBe(1000)
    expect(totkRoute.items.filter(item => item.chapter === 11).length).toBeGreaterThan(60)
  })

  it('includes shrine chests before completion with explicit source parent context', () => {
    const positions = new Map(points.map((point, i) => [point.id, i]))
    const chests = catalog.filter(point => point.category === 'chest' && point.parentId?.startsWith('shrine:'))
    expect(chests).toHaveLength(166)
    for (const chest of chests) {
      expect(positions.get(chest.id)).toBeLessThan(positions.get(chest.parentId!)!)
      expect(evidence.matches.find((match: { pointId: string }) => match.pointId === chest.id).sourceScope).toBe('shrine-interior')
    }
  })

  it('shares manual completion, filtering and resume IDs with the map catalog', () => {
    const rows = resolveRows(undefined, points, [{ profileId: 'test', pointId: points[0].id, status: 'complete', updatedAt: '2026-12-01' }])
    expect(rows[0].status).toBe('complete')
    expect(routeDirectory(rows, false).indices).not.toContain(0)
    expect(routeDirectory(rows, true).indices).toContain(0)
    expect(routeResumeIndex(rows, points[5].id)).toBe(5)
  })

  it('keeps individual Korok guides and links other objectives to their source chapter', () => {
    for (const point of points.filter(point => point.category === 'korok'))
      expect(point.guide).toBe(byId.get(point.id)?.guide)
    for (const point of points.filter(point => point.category !== 'korok'))
      expect(point.guide).toMatch(/faqs\/80877\/\d\d-/)
  })

  it('keeps markers, landmarks and connecting lines on the displayed layer', () => {
    const rows = resolveRows(undefined, catalog, [])
    const indices = points.map((_, i) => i)
    const anchors = points.map(point => point.at!)
    const breaks = new Set(objectives.flatMap((item, index) => item.jumpBefore || (index > 0 && item.point.layer !== points[index - 1].layer) ? [index] : []))
    const geometry = routeApproachGeometry(anchors, breaks, new Map()).legs
    for (const layer of ['sky', 'surface', 'depths'] as const) {
      const visible = routeLayerIndices(points, indices, layer)
      expect(visible.length).toBeGreaterThan(0)
      expect(visible.every(i => points[i].layer === layer)).toBe(true)
      const legs = routeLayerLegs(points, geometry, layer)
      expect(legs.every(leg => points[leg.from].layer === layer && points[leg.to].layer === layer)).toBe(true)
      const landmarks = routeLandmarks(rows, ['shrine', 'lightroot'], new Set(), layer)
      expect(landmarks.every(row => row.point.layer === layer)).toBe(true)
    }
  })
})
