import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint, GameMode, MapLayer } from '@/domain/game'
import { isExChest } from '@/games/chests'

export interface RouteItem {
  pointId: string
  jumpBefore?: boolean
  at?: number[]
  layer?: MapLayer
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
    objectives.push({ point: item.at || item.layer ? { ...point, ...(item.at ? { at: [item.at[0], item.at[1]] as [number, number] } : {}), ...(item.layer ? { layer: item.layer } : {}) } : point, jumpBefore })
    jumpBefore = false
  }
  return objectives
}

type RouteRow = Pick<ProgressRow, 'point' | 'status' | 'annotation'>

function required({ point }: RouteRow) {
  return point.category !== 'chest' || !!point.interior || !!point.parentId || isExChest('botw', point)
}

export function firstIncompleteIndex(rows: RouteRow[]) {
  return rows.findIndex(row => required(row) && row.status !== 'complete')
}

export function routeResumeIndex(rows: RouteRow[], savedPointId?: string) {
  const saved = savedPointId ? rows.findIndex(row => row.point.id === savedPointId) : -1
  if (saved >= 0)
    return saved
  const first = firstIncompleteIndex(rows)
  if (first >= 0)
    return first
  // Once required objectives are complete, optional chests must not rewind the route.
  return Math.max(0, rows.findLastIndex(required))
}

// Keep walkthrough indices for map labels, bookmarks and numeric searches.
export function routeDirectory(rows: readonly Pick<RouteRow, 'status'>[], showCompleted: boolean) {
  const indices: number[] = []
  const positions = new Map<number, number>()
  const completed = new Set<number>()
  rows.forEach(({ status }, index) => {
    if (status === 'complete') {
      completed.add(index)
      if (!showCompleted)
        return
    }
    positions.set(index, indices.length)
    indices.push(index)
  })
  return {
    completed,
    indices,
    positions,
    // If the last visible step was just completed, return to earlier omissions.
    resolve: (index: number) => indices.find(i => i >= index) ?? indices[0] ?? -1,
  }
}
