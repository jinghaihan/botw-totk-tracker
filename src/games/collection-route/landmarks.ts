import type { ProgressRow } from '@/domain/exploration'
import { isExplorationRow } from '@/domain/exploration'
import { categoryDisplayOrder } from '@/games/catalog'

export const defaultRouteLandmarkCategories = ['shrine', 'tower', 'village', 'stable']

function isExtraLandmark(row: ProgressRow, routePointIds: ReadonlySet<string>) {
  const { point } = row
  return !routePointIds.has(point.id) && isExplorationRow(row) && point.at && (point.layer ?? 'surface') === 'surface'
}

export function routeLandmarkCategories(rows: ProgressRow[], routePointIds: ReadonlySet<string>) {
  const available = new Set(rows.filter(row => isExtraLandmark(row, routePointIds)).map(row => row.point.category))
  return [...categoryDisplayOrder.filter(category => available.delete(category)), ...[...available].sort()]
}

export function routeLandmarks(rows: ProgressRow[], categories: string[], routePointIds: ReadonlySet<string>) {
  return rows.filter(row => categories.includes(row.point.category) && isExtraLandmark(row, routePointIds))
}
