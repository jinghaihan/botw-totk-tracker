import type { ProgressRow } from '@/domain/exploration'
import { surfaceLandmarkCategories, surfaceLandmarks } from '@/games/map-landmarks'

export const defaultRouteLandmarkCategories = ['shrine', 'tower', 'village', 'stable']

export function routeLandmarkCategories(rows: ProgressRow[], routePointIds: ReadonlySet<string>) {
  return surfaceLandmarkCategories(rows, routePointIds)
}

export function routeLandmarks(rows: ProgressRow[], categories: string[], routePointIds: ReadonlySet<string>) {
  return surfaceLandmarks(rows, categories, routePointIds)
}
