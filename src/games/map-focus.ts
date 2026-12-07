import type { Map as LeafletMap, PointTuple } from 'leaflet'
import { worldToMap } from '@/domain/coordinates'

type At = [number, number]
type Edge = 'left' | 'right' | 'top' | 'bottom'
interface Rectangle { left: number, right: number, top: number, bottom: number }
export interface FocusPadding { paddingTopLeft: PointTuple, paddingBottomRight: PointTuple }

// Measure the visible map instead of assuming fixed sidebar or detail-panel widths.
export function mapFocusPadding(viewport: Rectangle, panels: Partial<Record<Edge, Rectangle | undefined>>, margin = 24): FocusPadding {
  const inset = { left: margin, right: margin, top: margin, bottom: margin }
  for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
    const panel = panels[edge]
    if (!panel || panel.right <= panel.left || panel.bottom <= panel.top
      || panel.right <= viewport.left || panel.left >= viewport.right
      || panel.bottom <= viewport.top || panel.top >= viewport.bottom) {
      continue
    }
    const covered = { left: panel.right - viewport.left, right: viewport.right - panel.left, top: panel.bottom - viewport.top, bottom: viewport.bottom - panel.top }
    inset[edge] = Math.max(margin, covered[edge] + margin)
  }
  return { paddingTopLeft: [inset.left, inset.top], paddingBottomRight: [inset.right, inset.bottom] }
}

export function mapFocusCenter(size: At, padding: FocusPadding): At {
  return [(padding.paddingTopLeft[0] + size[0] - padding.paddingBottomRight[0]) / 2, (padding.paddingTopLeft[1] + size[1] - padding.paddingBottomRight[1]) / 2]
}

// Symmetric bounds retain the whole puzzle path while centering its selected collectible.
export function mapFocusBounds(at: At, context: At[]): [At, At] {
  const x = Math.max(0, ...context.map(point => Math.abs(point[0] - at[0])))
  const z = Math.max(0, ...context.map(point => Math.abs(point[1] - at[1])))
  return [[at[0] - x, at[1] - z], [at[0] + x, at[1] + z]]
}

export function centerMapPoint(map: LeafletMap, at: At, padding: FocusPadding, context?: At[]) {
  map.stop()
  if (context?.length) {
    map.fitBounds(mapFocusBounds(at, context).map(worldToMap), { ...padding, maxZoom: map.getMaxZoom(), animate: false })
  }
  const size = map.getSize()
  const center = mapFocusCenter([size.x, size.y], padding)
  const projected = map.project(worldToMap(at)).add([size.x / 2 - center[0], size.y / 2 - center[1]])
  map.setView(map.unproject(projected), map.getZoom(), { animate: false })
}
