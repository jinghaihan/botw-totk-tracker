import type { CatalogPoint } from '@/domain/game'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { indexHeroPath } from '../src/domain/hero-path-playback'
import { remainingRouteLegs, routeApproachGeometry, routeGeometry, routeLegs, routePlayback } from '../src/games/collection-route/geometry'
import route from '../src/games/collection-route/ordered.json'

const catalog = JSON.parse(readFileSync(new URL('../public/catalogs/botw.json', import.meta.url), 'utf8')) as CatalogPoint[]

describe('collection-route geometry', () => {
  it('builds display geometry independently of dense playback samples', () => {
    const anchors: [number, number][] = [[0, 0], [100, 0], [100, 100], [4000, 500], [4010, 500]]
    const jumps = new Set([3])
    const legs = routeLegs(anchors, jumps)
    const playback = routePlayback(anchors, jumps, legs)
    expect(legs).toEqual(routeGeometry(anchors, jumps).legs)
    expect(playback).toEqual(expect.objectContaining({ offsets: [0, expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number)] }))
    expect(legs.reduce((total, leg) => total + leg.points.length, 0)).toBeLessThan(playback.playback.length / 4)
    anchors.forEach((anchor, index) => expect(playback.playback[playback.offsets[index]]).toEqual(anchor))
    expect(playback.segments[0].end).toBe('warp')
    expect(playback.segments[1].points[0]).toEqual(anchors[3])
  })

  it('preserves every objective, including repeated positions', () => {
    const anchors: [number, number][] = [[0, 0], [100, 0], [100, 0], [100, 100]]
    const geometry = routeGeometry(anchors)
    for (const [index, anchor] of anchors.entries())
      expect(geometry.playback[geometry.offsets[index]]).toEqual(anchor)
    expect(geometry.playback.flat().every(Number.isFinite)).toBe(true)
    for (const segment of geometry.segments) {
      for (let i = 1; i < segment.points.length; i++) {
        const a = segment.points[i - 1]
        const b = segment.points[i]
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThanOrEqual(0.501)
      }
    }
  })

  it('softens corners within a bounded distance of the objective connection', () => {
    const { legs } = routeGeometry([[0, 0], [100, 0], [100, 100]])
    expect(legs[0].points.some(at => Math.abs(at[1]) > 1)).toBe(true)
    for (const at of legs[0].points) {
      expect(at[0]).toBeGreaterThanOrEqual(-12)
      expect(at[0]).toBeLessThanOrEqual(112)
      expect(Math.abs(at[1])).toBeLessThanOrEqual(12)
    }
  })

  it('keeps deliberate reversals straight rather than inventing a loop', () => {
    const { legs } = routeGeometry([[0, 0], [100, 0], [0, 0]])
    expect(legs.flatMap(leg => leg.points).every(at => at[1] === 0 && at[0] >= 0 && at[0] <= 100)).toBe(true)
  })

  it('splits warps in rendering and playback without interpolating across them', () => {
    const anchors: [number, number][] = [[0, 0], [10, 0], [4000, 500], [4010, 500]]
    const geometry = routeGeometry(anchors, new Set([2]))
    expect(geometry.legs.map(leg => [leg.from, leg.to])).toEqual([[0, 1], [2, 3]])
    const index = indexHeroPath({ segments: geometry.segments })
    expect(index.warps).toEqual([{ from: geometry.offsets[1], to: geometry.offsets[2] }])
    expect(geometry.playback.length).toBeLessThan(100)
    expect(geometry.segments[0].end).toBe('warp')
    expect(geometry.segments[1].points[0]).toEqual(anchors[2])
  })

  it('handles an empty route and an isolated objective', () => {
    expect(routeGeometry([]).segments).toEqual([])
    expect(routeGeometry([[1, 2]]).playback).toEqual([[1, 2]])
  })

  it('covers every Korok, shrine and memory in the BOTW catalog', () => {
    const ids = new Set(route.items.map(item => item.pointId))
    for (const category of ['korok', 'shrine', 'memory']) {
      const objectives = catalog.filter(point => point.category === category)
      expect(objectives.filter(point => !ids.has(point.id)).map(point => point.id)).toEqual([])
    }
    expect(catalog.filter(point => point.category === 'korok' && ids.has(point.id))).toHaveLength(900)
    expect(catalog.filter(point => point.category === 'shrine' && ids.has(point.id))).toHaveLength(136)
  })

  it('uses unique existing catalog IDs with valid map coordinates', () => {
    const byId = new Map(catalog.map(point => [point.id, point]))
    expect(new Set(route.items.map(item => item.pointId)).size).toBe(route.items.length)
    for (const item of route.items) {
      const point = byId.get(item.pointId)
      expect(point, item.pointId).toBeDefined()
      const at = point?.at ?? byId.get(point && 'parentId' in point ? point.parentId ?? '' : '')?.at
      expect(at?.length, item.pointId).toBe(2)
      expect(at?.every(Number.isFinite), item.pointId).toBe(true)
    }
  })
})

describe('filtered route lines', () => {
  it('keeps every original bend between steps 640 and 646 without the completed ends', () => {
    const legs = Array.from({ length: 8 }, (_, i) => ({ from: 639 + i, to: 640 + i }))
    const completed = new Set([639, 641, 642, 643, 644, 645, 647])
    const remaining = remainingRouteLegs(legs, completed)
    expect(remaining).toHaveLength(6)
    remaining.forEach((leg, i) => expect(leg).toBe(legs[i + 1]))
    completed.add(640)
    expect(remainingRouteLegs(legs, completed)).toEqual([])
    expect(remainingRouteLegs(legs, new Set())).toEqual(legs)
  })

  it('trims each side of a warp independently and never joins separate walks', () => {
    const legs = routeLegs([[0, 0], [10, 0], [20, 0], [300, 0], [310, 0], [320, 0]], new Set([3]))
    expect(remainingRouteLegs(legs, new Set([2, 3]))).toEqual([legs[0], legs[3]])
    expect(remainingRouteLegs(legs, new Set([1, 2, 3, 4]))).toEqual([])
    expect(remainingRouteLegs([], new Set())).toEqual([])
  })

  it('retains an unfinished puzzle approach even when it is the only remaining stop', () => {
    const { legs } = routeApproachGeometry([[0, 0], [20, 0], [50, 0]], new Set(), new Map([[1, [[10, 5]]]]))
    expect(remainingRouteLegs(legs, new Set([0, 2]))).toEqual([legs[1]])
    expect(remainingRouteLegs(legs, new Set([1]))).toEqual(legs)
    expect(remainingRouteLegs(legs, new Set([0, 1, 2]))).toEqual([])
  })

  it('drops a hidden warp approach without dropping the race, next leg or playback', () => {
    const geometry = routeApproachGeometry(
      [[0, 0], [0, 0], [20, 0], [30, 0]],
      new Set([2]),
      new Map([[2, [[10, 5]]]]),
      new Map([[2, [0, 0]]]),
    )
    const [, warp, puzzle, next] = geometry.legs
    expect(remainingRouteLegs(geometry.legs, new Set([0]))).toEqual([warp, puzzle, next])
    expect(remainingRouteLegs(geometry.legs, new Set([0, 1]))).toEqual([puzzle, next])
    expect(remainingRouteLegs(geometry.legs, new Set([0, 1, 2]))).toEqual([])
    expect(geometry.playback().segments[1].points[0]).toEqual([0, 0])
  })
})
