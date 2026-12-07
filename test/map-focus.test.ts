import { describe, expect, it } from 'vitest'
import { centerMapPoint, mapFocusBounds, mapFocusCenter, mapFocusPadding } from '../src/games/map-focus'

describe('map selection focus', () => {
  it('centers between the actual desktop panels, including non-default widths', () => {
    const padding = mapFocusPadding({ left: 0, right: 1440, top: 0, bottom: 1000 }, {
      left: { left: 16, right: 366, top: 16, bottom: 984 },
      right: { left: 1108, right: 1424, top: 16, bottom: 400 },
      top: { left: 400, right: 1000, top: 16, bottom: 60 },
    })
    expect(mapFocusCenter([1440, 1000], padding)).toEqual([737, 530])
  })

  it('uses the remaining space above a mobile detail sheet', () => {
    const padding = mapFocusPadding({ left: 0, right: 390, top: 56, bottom: 786 }, {
      top: { left: 0, right: 390, top: 0, bottom: 56 },
      bottom: { left: 0, right: 390, top: 450, bottom: 786 },
    })
    expect(mapFocusCenter([390, 730], padding)).toEqual([195, 197])
  })

  it('ignores hidden panels and overlays outside the map', () => {
    const padding = mapFocusPadding({ left: 0, right: 1440, top: 56, bottom: 900 }, {
      left: { left: 0, right: 0, top: 0, bottom: 0 },
      top: { left: 0, right: 1440, top: 0, bottom: 56 },
    })
    expect(mapFocusCenter([1440, 844], padding)).toEqual([720, 422])
  })

  it('keeps a race finish centered with the distant stump still inside its fitting bounds', () => {
    const at: [number, number] = [100, 100]
    expect(mapFocusBounds(at, [[-400, 200], [100, 100]])).toEqual([[-400, 0], [600, 200]])
    const bounds = mapFocusBounds(at, [[70, 90], [150, 200], [100, 100]])
    expect(bounds).toEqual([[50, 0], [150, 200]])
  })

  it('moves a point to the visible center even when it was already on screen, retaining its zoom', () => {
    let view: unknown
    let stopped = false
    const map = {
      stop: () => { stopped = true },
      getSize: () => ({ x: 1440, y: 1000 }),
      getZoom: () => 7,
      project: ([lat, lng]: number[]) => ({ add: ([x, y]: number[]) => [lng + x, lat + y] }),
      unproject: (point: unknown) => point,
      setView: (...args: unknown[]) => { view = args },
    }
    centerMapPoint(map as unknown as Parameters<typeof centerMapPoint>[0], [100, 200], { paddingTopLeft: [400, 80], paddingBottomRight: [40, 40] })
    expect(stopped).toBe(true)
    expect(view).toEqual([[-80, -220], 7, { animate: false }])
  })
})
