import type { ProgressRow } from '@/domain/exploration'
import type { MapLayer } from '@/domain/game'
import { isExplorationRow } from '@/domain/exploration'
import { categoryDisplayOrder } from '@/games/catalog'

export const defaultMaterialLandmarkCategories = ['tower', 'shrine'] as const

function isLayerLandmark(row: ProgressRow, excludeIds?: ReadonlySet<string>, layer: MapLayer = 'surface') {
  const { point } = row
  return (!excludeIds || !excludeIds.has(point.id)) && isExplorationRow(row) && Boolean(point.at) && (point.layer ?? 'surface') === layer
}

export function surfaceLandmarkCategories(rows: ProgressRow[], excludeIds?: ReadonlySet<string>, layer: MapLayer = 'surface') {
  const available = new Set(rows.filter(row => isLayerLandmark(row, excludeIds, layer)).map(row => row.point.category))
  return [...categoryDisplayOrder.filter(category => available.delete(category)), ...[...available].sort()]
}

export function surfaceLandmarks(rows: ProgressRow[], categories: readonly string[], excludeIds?: ReadonlySet<string>, layer: MapLayer = 'surface') {
  if (!categories.length)
    return []
  return rows.filter(row => categories.includes(row.point.category) && isLayerLandmark(row, excludeIds, layer))
}
