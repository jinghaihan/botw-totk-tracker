import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { routeObjectives } from '@/games/collection-route/objectives'
import route from '@/games/collection-route/ordered.json'
import { routeVideoGuide } from '@/games/collection-route/videos'
import videos from '@/games/collection-route/videos.json'

const catalog: CatalogPoint[] = JSON.parse(readFileSync('public/catalogs/botw.json', 'utf8'))

describe('collection-route video guides', () => {
  it('links the recorded Traveler bow chest to the correct part and approach', () => {
    expect(routeVideoGuide('chest:1675229188')).toEqual({
      url: 'https://www.bilibili.com/video/BV1pPpJ6QEUb/?p=7&t=790',
      part: 7,
      time: '13:10',
    })
  })

  it('does not invent a timestamp for added locations or unknown points', () => {
    for (const id of [undefined, '', 'location:Location_TimesShrine', 'location:Location_UMiiVillage', 'unknown'])
      expect(routeVideoGuide(id)).toBeUndefined()
  })

  it('keeps the forest and cliff rock Koroks at their verified video visits', () => {
    const objectives = routeObjectives(route.items, catalog, 'master')
    const forest = objectives[141].point
    const cliff = objectives[192].point
    expect([forest.id, forest.at]).toEqual(['korok:D56', [1886.2, 2418.7]])
    expect(routeVideoGuide(forest.id)).toEqual({
      url: 'https://www.bilibili.com/video/BV1pPpJ6QEUb/?p=7&t=2014',
      part: 7,
      time: '33:34',
    })
    expect([cliff.id, cliff.at]).toEqual(['korok:D55', [1682.7, 2327.6]])
    expect(routeVideoGuide(cliff.id)).toEqual({
      url: 'https://www.bilibili.com/video/BV1pPpJ6QEUb/?p=9&t=2288',
      part: 9,
      time: '38:08',
    })
  })

  it.each([
    [582, 'korok:C06', [506.9, -882.6], 28, '5:10', 310],
    [584, 'korok:C13', [1265.2, -707.3], 28, '9:42', 582],
    [1067, 'korok:L12', [625.2, 2305.9], 49, '3:20', 200],
    [1156, 'korok:L20', [833.8, 2434.6], 51, '47:00', 2820],
    [1462, 'korok:W36', [-4224.9, 2738.1], 68, '46:28', 2788],
    [1468, 'korok:W25', [-4876.9, 2469.7], 69, '1:32', 92],
  ] as const)('matches verified route visit %i to %s', (number, id, at, part, time, seconds) => {
    const objective = routeObjectives(route.items, catalog, 'master')[number - 1]
    expect([objective.point.id, objective.point.at]).toEqual([id, at])
    expect(routeVideoGuide(id)).toEqual({
      url: `https://www.bilibili.com/video/BV1pPpJ6QEUb/?p=${part}&t=${seconds}`,
      part,
      time,
    })
  })

  it('has one bounded source timestamp per recorded route objective', () => {
    const ids = new Set(route.items.map(item => item.pointId))
    const durations = new Map(videos.parts.map(part => [part.part, part.duration]))
    expect(videos.points).toHaveLength(1690)
    expect(new Set(videos.points.map(point => point.pointId)).size).toBe(videos.points.length)
    expect(videos.parts).toHaveLength(90)
    for (const point of videos.points) {
      expect(ids.has(point.pointId), point.pointId).toBe(true)
      expect(point.time, point.pointId).toBeGreaterThanOrEqual(0)
      expect(point.time, point.pointId).toBeLessThan(durations.get(point.part)!)
      const url = new URL(routeVideoGuide(point.pointId)!.url)
      expect(url.origin).toBe('https://www.bilibili.com')
      expect(Number(url.searchParams.get('p'))).toBe(point.part)
      expect(Number(url.searchParams.get('t'))).toBeGreaterThanOrEqual(0)
      expect(Number(url.searchParams.get('t'))).toBeLessThanOrEqual(point.time)
    }
    expect(route.items.filter(item => !routeVideoGuide(item.pointId))).toHaveLength(87)
  })

  it('keeps video identity after filtering Master Mode encounters', () => {
    for (const mode of ['normal', 'master'] as const) {
      const objectives = routeObjectives(route.items, catalog, mode)
      const chest = objectives.find(({ point }) => point.id === 'chest:1675229188')!
      expect(routeVideoGuide(chest.point.id)?.url).toContain('p=7&t=790')
    }
  })
})
