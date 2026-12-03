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
