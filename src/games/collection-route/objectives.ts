import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint, GameMode } from '@/domain/game'
import { shrineState } from '@/domain/exploration'
import { isExChest } from '@/games/chests'

export interface RouteItem {
  pointId: string
  jumpBefore?: boolean
  at?: number[]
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
    objectives.push({ point: item.at ? { ...point, at: [item.at[0], item.at[1]] } : point, jumpBefore })
    jumpBefore = false
  }
  return objectives
}

export function routeResumeIndex(rows: Pick<ProgressRow, 'point' | 'status' | 'annotation'>[]) {
  const required = (row: Pick<ProgressRow, 'point' | 'status' | 'annotation'>) => {
    const { point } = row
    return shrineState(row) !== 'discovered' && (point.category !== 'chest' || !!point.interior || !!point.parentId || isExChest('botw', point))
  }
  const first = rows.findIndex(row => required(row) && row.status !== 'complete')
  if (first >= 0)
    return first
  // Optional chests and discovered shrines must not rewind the route.
  return Math.max(0, rows.findLastIndex(required))
}
