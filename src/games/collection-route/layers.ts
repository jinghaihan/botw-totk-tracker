import type { RouteLeg } from './geometry'
import type { CatalogPoint, MapLayer } from '@/domain/game'

export function routeLayerIndices(points: readonly CatalogPoint[], indices: readonly number[], layer: MapLayer) {
  return indices.filter(index => (points[index].layer ?? 'surface') === layer)
}

export function routeLayerLegs(points: readonly CatalogPoint[], legs: readonly RouteLeg[], layer: MapLayer) {
  return legs.filter(leg => (points[leg.from].layer ?? 'surface') === layer && (points[leg.to].layer ?? 'surface') === layer)
}
