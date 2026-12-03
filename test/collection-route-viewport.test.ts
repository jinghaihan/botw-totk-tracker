import { describe, expect, it } from 'vitest'
import { intersectsRouteBounds, routeBounds } from '../src/games/collection-route/viewport'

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
