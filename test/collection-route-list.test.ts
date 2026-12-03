import { describe, expect, it } from 'vitest'
import { listIndex, listOffsets, listWindow } from '../src/games/collection-route/list-window'

describe('route list window', () => {
  it('handles an empty list without spacers or indices', () => {
    expect(listWindow(listOffsets([]), 0, 600)).toEqual({ start: 0, end: 0, top: 0, bottom: 0 })
  })
  it('preserves mixed row heights and original indices in a distant window', () => {
    const heights = Array.from({ length: 1777 }, (_, i) => i % 3 ? 51 : 79)
    const offsets = listOffsets(heights)
    const window = listWindow(offsets, offsets[1500] + 10, 400)
    expect(listIndex(offsets, offsets[1500] + 10)).toBe(1500)
    expect(window.start).toBe(1492)
    expect(window.end).toBeGreaterThan(1506)
    expect(window.end - window.start).toBeLessThan(30)
    expect(window.top + heights.slice(window.start, window.end).reduce((a, b) => a + b, 0) + window.bottom).toBe(offsets.at(-1))
  })
  it('includes the last row at the end and clamps overscan to the list', () => {
    const offsets = listOffsets([51, 79, 51])
    expect(listWindow(offsets, 0, 50, 0)).toEqual({ start: 0, end: 1, top: 0, bottom: 130 })
    expect(listIndex(offsets, 51)).toBe(1)
    expect(listWindow(offsets, 500, 50, 0)).toEqual({ start: 2, end: 3, top: 130, bottom: 0 })
  })
})
