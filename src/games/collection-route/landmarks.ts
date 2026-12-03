import type { ProgressRow } from '@/domain/exploration'

export const routeLandmarkCategories = ['shrine', 'tower', 'village', 'stable']

export function routeLandmarks(rows: ProgressRow[], categories: string[]) {
  return rows.filter(({ point }) => routeLandmarkCategories.includes(point.category)
    && categories.includes(point.category) && point.at && !point.interior && (point.layer ?? 'surface') === 'surface')
}
