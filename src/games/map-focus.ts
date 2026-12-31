import type { Map as LeafletMap, PointTuple } from 'leaflet'
import type { CatalogPoint } from '@/domain/game'
import { worldToMap } from '@/domain/coordinates'
import { isRollingPuzzle } from '@/domain/game'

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

// A phone in landscape has the same drawer beside the map and horizontal controls above it.
export function drawerFocusPadding(host: HTMLElement, drawer: Element | undefined, side: boolean) {
  const controls = host.parentElement?.querySelector('.map-controls')?.getBoundingClientRect()
  const player = host.parentElement?.querySelector('.collection-route .hero-path-player')?.getBoundingClientRect()
  const horizontal = controls && controls.width > controls.height
  const sheet = drawer?.getBoundingClientRect()
  return mapFocusPadding(host.getBoundingClientRect(), {
    left: side ? sheet : undefined,
    bottom: player ?? (side ? undefined : sheet),
    top: horizontal ? controls : undefined,
    right: horizontal ? undefined : controls,
  })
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

export function centerMapPoint(map: LeafletMap, at: At, padding: FocusPadding, puzzle?: CatalogPoint['korokPath']) {
  map.stop()
  if (puzzle && (isRollingPuzzle(puzzle) || puzzle.points[0].every((n, i) => n === at[i]))) {
    // Fit the whole path, leaving space for both labels above the mobile sheet.
    const positions = [at, ...puzzle.points, ...puzzle.otherStarts ?? []]
    const host = map.getContainer()
    const controls = host.parentElement?.querySelector('.map-control-stack')?.getBoundingClientRect()
    const right = controls?.width && controls.height > controls.width ? host.getBoundingClientRect().right - controls.left : 0
    const [left, top] = padding.paddingTopLeft
    const [panel, bottom] = padding.paddingBottomRight
    const extraY = Math.min(40, Math.max(0, (map.getSize().y - top - bottom - 80) / 2))
    map.fitBounds(positions.map(worldToMap), {
      paddingTopLeft: [left + 36, top + extraY],
      paddingBottomRight: [Math.max(panel, right + 16) + 36, bottom + extraY],
      maxZoom: map.getMaxZoom(),
      animate: false,
    })
    return
  }
  if (puzzle) {
    map.fitBounds(mapFocusBounds(at, puzzle.points).map(worldToMap), { ...padding, maxZoom: map.getMaxZoom(), animate: false })
  }
  const size = map.getSize()
  const center = mapFocusCenter([size.x, size.y], padding)
  const projected = map.project(worldToMap(at)).add([size.x / 2 - center[0], size.y / 2 - center[1]])
  map.setView(map.unproject(projected), map.getZoom(), { animate: false })
}
