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
