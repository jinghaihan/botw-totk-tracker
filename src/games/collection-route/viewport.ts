import type { At } from './geometry'

export type RouteBounds = [number, number, number, number]

export function routeBounds(points: At[]): RouteBounds {
  let west = Infinity
  let north = Infinity
  let east = -Infinity
  let south = -Infinity
  for (const [x, z] of points) {
    west = Math.min(west, x)
    north = Math.min(north, z)
    east = Math.max(east, x)
    south = Math.max(south, z)
  }
  return [west, north, east, south]
}

export function intersectsRouteBounds(a: RouteBounds, b: RouteBounds) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]
}

export interface RouteMarkerGroup {
  at: At
  indices: number[]
  cluster: boolean
}

// Anchor buckets in world space so panning never changes their membership.
// At exploration zoom, only objectives at the very same coordinate share a pin.
export function routeMarkerGroups(anchors: At[], indices: number[], selected: number, pixelsPerUnit: number) {
  if (pixelsPerUnit >= 1) {
    const positions = new Map<string, RouteMarkerGroup>()
    for (const index of indices) {
      const at = anchors[index]
      const key = at.join(',')
      const existing = positions.get(key)
      if (existing)
        existing.indices.push(index)
      else positions.set(key, { at, indices: [index], cluster: false })
    }
    return [...positions.values()]
  }
  const radius = 56 / pixelsPerUnit
  const groups: RouteMarkerGroup[] = []
  const cells = new Map<string, RouteMarkerGroup[]>()
  for (const index of indices) {
    const at = anchors[index]
    if (index === selected) {
      groups.push({ at, indices: [index], cluster: false })
      continue
    }
    const x = Math.floor(at[0] / radius)
    const y = Math.floor(at[1] / radius)
    let match: RouteMarkerGroup | undefined
    let nearest = radius
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = cells.get(`${x + dx},${y + dy}`)
        if (!bucket)
          continue
        for (const candidate of bucket) {
          const distance = Math.hypot(candidate.at[0] - at[0], candidate.at[1] - at[1])
          if (distance < nearest) {
            match = candidate
            nearest = distance
          }
        }
      }
    }
    if (match) {
      match.indices.push(index)
      match.cluster = true
    }
    else {
      const group = { at, indices: [index], cluster: false }
      groups.push(group)
      const key = `${x},${y}`
      const bucket = cells.get(key)
      if (bucket)
        bucket.push(group)
      else cells.set(key, [group])
    }
  }
  return groups
}

// Keep every icon at its true coordinate. Only move the existing number badge,
// preferring its usual top-right corner and reserving the selected step first.
export function routeBadgeLayout(centers: At[]) {
  const icons: RouteBounds[] = centers.map(([x, y]) => [x - 14, y - 16, x + 14, y + 16])
  const badges: RouteBounds[] = []
  return (index: number, width: number): At => {
    const [x, y] = centers[index]
    for (let gap = 0; ; gap += 22) {
      for (const top of [y - 25 - gap, y + 5 + gap]) {
        for (const left of [x + 6, x - 6 - width]) {
          const box: RouteBounds = [left - 1, top - 1, left + width + 1, top + 21]
          // The badge overlaps its own hexagon by design.
          if (badges.some(rect => intersectsRouteBounds(box, rect)) || icons.some((rect, i) => i !== index && intersectsRouteBounds(box, rect)))
            continue
          badges.push(box)
          return [left - x - 6, top - y + 25]
        }
      }
    }
  }
}
