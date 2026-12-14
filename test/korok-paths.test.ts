import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import paths from '../scripts/botw-korok-paths.json'
import { routeApproachGeometry } from '../src/games/collection-route/geometry'

const catalog = JSON.parse(readFileSync('public/catalogs/botw.json', 'utf8')) as CatalogPoint[]

describe('botw Korok paths', () => {
  it('preserves all 900 identities across races, flower trails and rolling puzzles', () => {
    const koroks = catalog.filter(point => point.category === 'korok')
    expect(koroks).toHaveLength(900)
    const marked = koroks.filter(point => point.korokPath)
    expect(marked).toHaveLength(128)
    expect(marked.filter(point => point.korokPath!.kind === 'race')).toHaveLength(51)
    expect(marked.filter(point => point.korokPath!.kind === 'flowers')).toHaveLength(46)
    expect(new Set(Object.values(paths.points).map(point => point.actors[0])).size).toBe(128)
    for (const point of marked) {
      const source = paths.points[point.id as keyof typeof paths.points]
      expect(point.key).toMatch(new RegExp(`^MainField_Npc_HiddenKorok(?:Fly|Ground)_${source.korokActor}$`))
      expect(point.korokPath).toEqual({ kind: source.kind, points: source.points, otherStarts: 'otherStarts' in source ? source.otherStarts : undefined })
      expect(point.korokPath!.points[0]).not.toEqual(point.korokPath!.points.at(-1))
      expect(source.points).toHaveLength(source.actors.length)
      expect(new Set(source.actors).size).toBe(source.actors.length)
    }
    expect(paths.points['korok:H07'].points[0]).toEqual([-4251.8, -3590.2])
    expect(paths.points['korok:W58'].cells).toContain('C-8')
    for (const id of ['korok:T06', 'korok:W63', 'korok:L47', 'korok:L65', 'korok:Z13'])
      expect(koroks.find(point => point.id === id)?.korokPath?.kind).toBe('race')
    expect(paths.points['korok:A35'].kind).toBe('flowers')
    expect(paths.points['korok:A35'].points).toHaveLength(10)
  })

  it('identifies all rolling starts, including separate placements and the empty slots in rock patterns', () => {
    const rolling = catalog.filter(point => point.detail === 'Roll a Boulder')
    expect(rolling).toHaveLength(31)
    expect(rolling.filter(point => point.korokPath?.kind === 'boulder')).toHaveLength(28)
    expect(rolling.filter(point => point.korokPath?.kind === 'snowball').map(p => p.id)).toEqual(['korok:G26', 'korok:H57'])
    expect(paths.points['korok:Z19'].kind).toBe('ironball')
    expect(paths.points['korok:D24'].points).toEqual([[605.8, 1468.4], [664.6, 1468.8]])
    expect(paths.points['korok:C51'].actors).toEqual([1171444427, 1357554238])
    expect(paths.points['korok:L34'].actors).toEqual([2410372881, 4086602143])
    expect(paths.points['korok:N13'].actors).toEqual([707719713, 1076112657])
    const starts = rolling.flatMap(({ korokPath }) => {
      expect(korokPath?.points).toHaveLength(2)
      return [korokPath!.points[0], ...korokPath!.otherStarts ?? []]
    })
    expect(new Set(starts.map(at => at.join(','))).size).toBe(63)
  })

  it('approaches one of the three A07 boulders without adding stops for the others', () => {
    const { points, otherStarts } = catalog.find(p => p.id === 'korok:A07')!.korokPath!
    expect(otherStarts).toHaveLength(2)
    const data = routeApproachGeometry([points[1]], new Set(), new Map([[0, points.slice(0, -1)]])).playback()
    expect(data.playback[0]).toEqual([4010.3, -3207.7])
    expect(data.offsets).toHaveLength(1)
    expect(data.playback[data.offsets[0]]).toEqual([3783.2, -3360.2])
  })

  it('keeps the entire flower activation chain, including the first and final flower', () => {
    expect(paths.points['korok:H24'].actors).toEqual([465280872, 3504819405, 1450393187, 2637163974, 1260261929])
    expect(paths.points['korok:H24'].points[0]).toEqual([-4201.4, -3117.9])
    expect(paths.points['korok:H24'].points.at(-1)).toEqual([-4227.9, -3135])
    const counts = Object.values(paths.points).filter(point => point.kind === 'flowers').map(point => point.points.length)
    expect(counts.filter(count => count === 5)).toHaveLength(38)
    expect(counts.filter(count => count === 10)).toHaveLength(8)
  })

  it('travels to the starting stump before the finish without adding a checklist objective', () => {
    const anchors: [number, number][] = [[0, 0], [100, 0], [200, 0]]
    const geometry = routeApproachGeometry(anchors, new Set(), new Map([[1, [[70, 20]]]]))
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
    const geometry = routeApproachGeometry([[0, 0], [1100, 0]], new Set([1]), new Map([[1, [[1000, 0]]]]))
    const data = geometry.playback()
    expect(geometry.legs.map(leg => [leg.from, leg.to])).toEqual([[1, 1]])
    expect(data.segments[0].end).toBe('warp')
    expect(data.segments[1].points[0]).toEqual([1000, 0])
    expect(data.playback[data.offsets[1]]).toEqual([1100, 0])
  })

  it('starts a route at the first stump and handles an empty route', () => {
    const data = routeApproachGeometry([[100, 0]], new Set(), new Map([[0, [[50, 0]]]])).playback()
    expect(data.playback[0]).toEqual([50, 0])
    expect(data.playback[data.offsets[0]]).toEqual([100, 0])
    expect(routeApproachGeometry([], new Set(), new Map()).playback().offsets).toEqual([])
  })
  it('visits every flower in order while retaining one completion offset per objective', () => {
    const flowers: [number, number][] = [[30, 20], [40, 10], [50, 30], [70, 20]]
    const anchors: [number, number][] = [[0, 0], [100, 0], [200, 0]]
    const geometry = routeApproachGeometry(anchors, new Set(), new Map([[1, flowers]]))
    const data = geometry.playback()
    const positions = flowers.map(flower => data.playback.findIndex(at => at[0] === flower[0] && at[1] === flower[1]))
    expect(positions.every((position, index) => position > (positions[index - 1] ?? 0))).toBe(true)
    expect(positions.at(-1)).toBeLessThan(data.offsets[1])
    expect(data.offsets).toHaveLength(anchors.length)
    expect(geometry.legs.map(leg => leg.to)).toEqual([1, 1, 1, 1, 1, 2])
  })
})
