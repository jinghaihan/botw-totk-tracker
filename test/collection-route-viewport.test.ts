import type { At } from '../src/games/collection-route/geometry'
import { describe, expect, it } from 'vitest'
import { intersectsRouteBounds, routeBounds, routeMarkerGroups } from '../src/games/collection-route/viewport'

describe('route viewport culling', () => {
  it('keeps a route crossing the viewport when both endpoints are outside', () => {
    expect(intersectsRouteBounds([0, 0, 100, 100], routeBounds([[-200, 50], [300, 50]]))).toBe(true)
  })
  it('includes curve extrema and boundary intersections', () => {
    const bounds = routeBounds([[10, 10], [50, -15], [100, 10]])
    expect(bounds).toEqual([10, -15, 100, 10])
    expect(intersectsRouteBounds([40, -20, 60, -15], bounds)).toBe(true)
    expect(intersectsRouteBounds([101, 0, 200, 100], bounds)).toBe(false)
  })
})

describe('route markers at different map scales', () => {
  it('clusters only visible steps, leaving the selection independent on the overview', () => {
    const anchors: At[] = [[-50, -50], [0, 0], [10, 20], [100, 20], [1100, 0]]
    const indices = [0, 2, 3, 4]
    const groups = routeMarkerGroups(anchors, indices, 2, 0.125)
    expect(groups.map(g => g.indices)).toEqual([[0, 3], [2], [4]])
    expect(groups.map(g => g.cluster)).toEqual([true, false, false])
    expect(groups[1].at).toEqual(anchors[2])
    expect(routeMarkerGroups(anchors, [], 2, 0.125)).toEqual([])
    expect(routeMarkerGroups(anchors, indices, 2, 1).map(g => g.indices)).toEqual([[0], [2], [3], [4]])
  })

  it('keeps co-located shrine objectives numbered and separates nearby stops on zoom', () => {
    const anchors: At[] = [[-10, -2], [-10, -2], [10, 3]]
    const groups = routeMarkerGroups(anchors, [0, 1, 2], 1, 1)
    expect(groups).toEqual([{ at: anchors[0], indices: [0, 1, 2], cluster: false }])
    expect(routeMarkerGroups(anchors, [0, 1, 2], 1, 4).map(g => g.indices)).toEqual([[0, 1], [2]])
  })
})
