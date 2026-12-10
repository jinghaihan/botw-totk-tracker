import type { CatalogPoint, GameSnapshot, PointAnnotation, PointStatus } from './game'
import type { ProfileView } from '@/storage/profiles'
import { createProgressReader } from './completion'

export interface ProgressRow {
  point: CatalogPoint
  automatic?: PointStatus
  status: PointStatus
  annotation?: PointAnnotation
  chests?: { total: number | null, opened: number | null, complete: boolean | undefined }
}

export type ShrineState = 'undiscovered' | 'discovered' | 'complete'

export function shrineState(row: Pick<ProgressRow, 'point' | 'status' | 'annotation'>): ShrineState | undefined {
  if (row.point.category !== 'shrine')
    return undefined
  return row.status === 'complete' ? 'complete' : row.annotation?.discovered ? 'discovered' : 'undiscovered'
}

export function trackableRows(rows: ProgressRow[]) {
  // Plain map labels have no discovery event; do not count them as unexplored.
  return rows.filter(row => row.point.category !== 'landmark' && row.point.category !== 'material' && isExplorationRow(row))
}

export function isExplorationRow({ point }: ProgressRow) {
  return !point.interior && !(point.category === 'location' && point.rule === 'manual')
}

export function categoryProgress(rows: ProgressRow[]) {
  const counts = new Map<string, { done: number, total: number }>()
  for (const { point, status } of trackableRows(rows)) {
    const count = counts.get(point.category) ?? { done: 0, total: 0 }
    count.total++
    count.done += Number(status === 'complete')
    counts.set(point.category, count)
  }
  return counts
}

export function resolveRows(snapshot: GameSnapshot | undefined, points: CatalogPoint[], annotations: PointAnnotation[]): ProgressRow[] {
  const reader = snapshot ? createProgressReader(snapshot) : undefined
  const annotationsByPoint = new Map(annotations.map(a => [a.pointId, a]))
  const children = new Map<string, ProgressRow[]>()
  const rows = points.map((point): ProgressRow => {
    const automatic = reader?.status(point)
    let annotation = annotationsByPoint.get(point.id)
    for (const id of point.alternateIds ?? []) {
      const alternate = annotationsByPoint.get(id)
      if (alternate && (!annotation || alternate.updatedAt > annotation.updatedAt))
        annotation = alternate
    }
    const status = annotation?.status ?? automatic ?? 'incomplete'
    const row = { point, automatic, status, annotation }
    if (point.parentId) {
      const siblings = children.get(point.parentId) ?? []
      siblings.push(row)
      children.set(point.parentId, siblings)
    }
    return row
  })
  for (const row of rows) {
    if (row.point.category !== 'shrine' && row.point.category !== 'temple')
      continue
    const contents = children.get(row.point.id) ?? []
    if (contents.length) {
      const opened = contents.filter(row => row.status === 'complete').length
      row.chests = { total: contents.length, opened, complete: opened === contents.length }
    }
    else if (reader && row.point.category === 'shrine') {
      row.chests = reader.shrineChests(row.point, [])
    }
  }
  return rows
}

export function filterRows(rows: ProgressRow[], view: Omit<ProfileView, 'profileId'>, activeId?: string) {
  const query = view.search.trim().toLocaleLowerCase()
  return rows.filter((row) => {
    const p = row.point
    if (view.categories !== null && !view.categories.includes(p.category))
      return false
    if (p.interior || (p.at && (p.layer ?? 'surface') !== view.layer))
      return false
    if (query && !`${p.name} ${(p.aliases ?? []).join(' ')} ${p.id} ${p.detail ?? ''} ${p.region ?? ''}`.toLocaleLowerCase().includes(query))
      return false
    // Keep the active point available for an immediate correction after marking it complete.
    if (view.status === 'incomplete' && row.status === 'complete' && p.id !== activeId)
      return false
    return true
  })
}
