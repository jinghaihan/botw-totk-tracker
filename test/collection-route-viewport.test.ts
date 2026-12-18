import type { At } from '../src/games/collection-route/geometry'
import { describe, expect, it } from 'vitest'
import { intersectsRouteBounds, routeBadgeLayout, routeBounds, routeMarkerGroups } from '../src/games/collection-route/viewport'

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
    expect(groups).toEqual([
      { at: anchors[0], indices: [0, 1], cluster: false },
      { at: anchors[2], indices: [2], cluster: false },
    ])
    expect(routeMarkerGroups(anchors, [0, 1, 2], 1, 4).map(g => g.indices)).toEqual([[0, 1], [2]])
  })

  it('keeps W24 and the W23 finish separately selectable at the default zoom', () => {
    const anchors: At[] = [[-2059.9, 2420.1], [-2066.7, 2397]]
    for (const selected of [0, 1]) {
      const groups = routeMarkerGroups(anchors, [0, 1], selected, 1)
      expect(groups.map(g => g.indices)).toEqual([[0], [1]])
      expect(groups.map(g => g.at)).toEqual(anchors)
    }
  })

  it('keeps the normal badge position when clear and separates even sub-icon distances', () => {
    expect(routeBadgeLayout([[0, 0]])(0, 34)).toEqual([0, 0])
    const centers: At[] = [[0, 0], [-7, -23], [1, 0], [0, 1], [0, 0]]
    const place = routeBadgeLayout(centers)
    const boxes = centers.map(([x, y], i) => {
      const [dx, dy] = place(i, 34)
      return [x + 6 + dx, y - 25 + dy, x + 40 + dx, y - 5 + dy] as [number, number, number, number]
    })
    for (const [i, box] of boxes.entries())
      expect(boxes.slice(i + 1).some(other => intersectsRouteBounds(box, other))).toBe(false)
  })
})
