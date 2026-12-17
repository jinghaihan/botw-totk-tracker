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
// At close range, retain the numbered labels for overlapping stops (e.g. shrine chests).
export function routeMarkerGroups(anchors: At[], indices: number[], selected: number, pixelsPerUnit: number) {
  const overview = pixelsPerUnit < 1
  const radius = (overview ? 56 : 35) / pixelsPerUnit
  const groups: RouteMarkerGroup[] = []
  const cells = new Map<string, RouteMarkerGroup[]>()
  for (const index of indices) {
    const at = anchors[index]
    if (overview && index === selected) {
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
      match.cluster = overview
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
