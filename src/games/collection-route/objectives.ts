import type { CatalogPoint, GameMode } from '@/domain/game'

export interface RouteItem {
  pointId: string
  jumpBefore?: boolean
}

export function routeObjectives(items: RouteItem[], catalog: CatalogPoint[], mode: GameMode = 'unknown') {
  const byId = new Map(catalog.map(point => [point.id, point]))
  const objectives: { point: CatalogPoint, jumpBefore: boolean }[] = []
  let jumpBefore = false
  for (const item of items) {
    jumpBefore ||= !!item.jumpBefore
    const point = byId.get(item.pointId)
    if (!point || (point.mode && point.mode !== mode))
      continue
    objectives.push({ point, jumpBefore })
    jumpBefore = false
  }
  return objectives
}
