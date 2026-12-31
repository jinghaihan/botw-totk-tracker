import type { ProgressRow } from '@/domain/exploration'
import type { MapLayer } from '@/domain/game'
import { surfaceLandmarkCategories, surfaceLandmarks } from '@/games/map-landmarks'

export const defaultRouteLandmarkCategories = ['shrine', 'tower', 'village', 'stable']

export function routeLandmarkCategories(rows: ProgressRow[], routePointIds: ReadonlySet<string>, layer: MapLayer = 'surface') {
  return surfaceLandmarkCategories(rows, routePointIds, layer)
}

export function routeLandmarks(rows: ProgressRow[], categories: string[], routePointIds: ReadonlySet<string>, layer: MapLayer = 'surface') {
  return surfaceLandmarks(rows, categories, routePointIds, layer)
}
