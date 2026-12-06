import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import races from '../scripts/botw-korok-races.json'
import { routeApproachGeometry } from '../src/games/collection-route/geometry'

const catalog = JSON.parse(readFileSync('public/catalogs/botw.json', 'utf8')) as CatalogPoint[]

describe('botw Korok race approaches', () => {
  it('preserves all 900 collection identities and gives each of the 46 races a linked starting stump', () => {
    const koroks = catalog.filter(point => point.category === 'korok')
    expect(koroks).toHaveLength(900)
    const marked = koroks.filter(point => point.korokRace)
    expect(marked).toHaveLength(46)
    expect(marked.map(point => point.id).sort()).toEqual(koroks.filter(point => point.detail === 'Goal Ring (Race)').map(point => point.id).sort())
    expect(new Set(Object.values(races.points).map(point => point.startActor)).size).toBe(46)
    for (const point of marked) {
      const source = races.points[point.id as keyof typeof races.points]
      expect(point.key).toBe(`MainField_Npc_HiddenKorokFly_${source.korokActor}`)
      expect(point.korokRace).toEqual({ start: source.start, goal: source.goal })
      expect(Math.hypot(point.at![0] - source.goal[0], point.at![1] - source.goal[1])).toBeLessThan(2.1)
      expect(point.korokRace!.start).not.toEqual(point.korokRace!.goal)
    }
    expect(races.points['korok:H07'].start).toEqual([-4251.8, -3590.2])
    expect(races.points['korok:W58'].cell).toBe('C-8')
  })

  it('travels to the starting stump before the finish without adding a checklist objective', () => {
    const anchors: [number, number][] = [[0, 0], [100, 0], [200, 0]]
    const geometry = routeApproachGeometry(anchors, new Set(), new Map([[1, [70, 20]]]))
    const data = geometry.playback()
    expect(geometry.legs.map(leg => [leg.from, leg.to])).toEqual([[0, 1], [1, 1], [1, 2]])
    const start = data.playback.findIndex(at => at[0] === 70 && at[1] === 20)
    expect(start).toBeGreaterThan(0)
    expect(start).toBeLessThan(data.offsets[1])
    expect(data.offsets).toHaveLength(3)
    anchors.forEach((at, index) => expect(data.playback[data.offsets[index]]).toEqual(at))
    expect(geometry.legs[2].points[0]).toEqual(anchors[1])
  })

  it('lands at the stump after a warp, then continues to the same objective finish', () => {
    const geometry = routeApproachGeometry([[0, 0], [1100, 0]], new Set([1]), new Map([[1, [1000, 0]]]))
    const data = geometry.playback()
    expect(geometry.legs.map(leg => [leg.from, leg.to])).toEqual([[1, 1]])
    expect(data.segments[0].end).toBe('warp')
    expect(data.segments[1].points[0]).toEqual([1000, 0])
    expect(data.playback[data.offsets[1]]).toEqual([1100, 0])
  })

  it('starts a route at the first stump and handles an empty route', () => {
    const data = routeApproachGeometry([[100, 0]], new Set(), new Map([[0, [50, 0]]])).playback()
    expect(data.playback[0]).toEqual([50, 0])
    expect(data.playback[data.offsets[0]]).toEqual([100, 0])
    expect(routeApproachGeometry([], new Set(), new Map()).playback().offsets).toEqual([])
  })
})
