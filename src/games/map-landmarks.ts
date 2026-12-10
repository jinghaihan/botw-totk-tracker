import type { ProgressRow } from '@/domain/exploration'
import { isExplorationRow } from '@/domain/exploration'
import { categoryDisplayOrder } from '@/games/catalog'

export const defaultMaterialLandmarkCategories = ['tower', 'shrine'] as const

function isSurfaceLandmark(row: ProgressRow, excludeIds?: ReadonlySet<string>) {
  const { point } = row
  return (!excludeIds || !excludeIds.has(point.id)) && isExplorationRow(row) && Boolean(point.at) && (point.layer ?? 'surface') === 'surface'
}

export function surfaceLandmarkCategories(rows: ProgressRow[], excludeIds?: ReadonlySet<string>) {
  const available = new Set(rows.filter(row => isSurfaceLandmark(row, excludeIds)).map(row => row.point.category))
  return [...categoryDisplayOrder.filter(category => available.delete(category)), ...[...available].sort()]
}

export function surfaceLandmarks(rows: ProgressRow[], categories: readonly string[], excludeIds?: ReadonlySet<string>) {
  if (!categories.length)
    return []
  return rows.filter(row => categories.includes(row.point.category) && isSurfaceLandmark(row, excludeIds))
}
