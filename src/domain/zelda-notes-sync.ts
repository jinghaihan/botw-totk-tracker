import type { CatalogPoint, GameSnapshot, PointAnnotation } from './game'
import type { ZeldaNotesMappedProgress } from './zelda-notes'
import { resolveRows } from './exploration'

export interface ZeldaNotesConflict {
  point: CatalogPoint
  local: 'complete' | 'discovered'
  official: 'incomplete' | 'undiscovered'
}

export interface ZeldaNotesSyncDecision {
  reviewed: ZeldaNotesConflict[]
  adoptOfficial: string[]
}

export function sameZeldaNotesConflicts(left: ZeldaNotesConflict[], right: ZeldaNotesConflict[]) {
  const signature = (rows: ZeldaNotesConflict[]) => rows.map(row => `${row.point.id}:${row.local}:${row.official}`).sort().join('\n')
  return signature(left) === signature(right)
}

/** Replace only comparable official records, including their legacy aliases. */
export function planZeldaNotesSync(progress: ZeldaNotesMappedProgress, catalog: CatalogPoint[], annotations: PointAnnotation[], profileId: string, syncedAt: string, options: { snapshot?: GameSnapshot, adoptOfficial?: string[] } = {}) {
  const points = new Map(catalog.map(point => [point.id, point]))
  const records = annotations.filter(record => record.profileId === profileId)
  const existing = new Map(records.map(record => [record.pointId, record]))
  const upsert: PointAnnotation[] = []
  const remove = new Set<string>()
  const discovery = new Map(progress.observations.filter(row => row.meaning === 'visited' && row.value !== undefined && points.get(row.pointId)?.category === 'shrine').map(row => [row.pointId, row.value!] as const))
  const conflicts: ZeldaNotesConflict[] = []
  for (const row of resolveRows(options.snapshot, catalog, records)) {
    if (row.point.category === 'shrine') {
      if (discovery.get(row.point.id) === false && (row.status === 'complete' || row.annotation?.discovered))
        conflicts.push({ point: row.point, local: row.status === 'complete' ? 'complete' : 'discovered', official: 'undiscovered' })
    }
    else if (row.status === 'complete' && progress.completion[row.point.id] === 'incomplete') {
      conflicts.push({ point: row.point, local: 'complete', official: 'incomplete' })
    }
  }
  const adopted = new Set(options.adoptOfficial)
  const conflicting = new Set(conflicts.map(row => row.point.id))
  const covered = new Set([...Object.keys(progress.completion), ...discovery.keys()])
  for (const pointId of covered) {
    const point = points.get(pointId)
    if (!point || (conflicting.has(pointId) && !adopted.has(pointId)))
      continue
    let previous = existing.get(pointId)
    for (const alias of point.alternateIds ?? []) {
      const alternate = existing.get(alias)
      if (alternate && (!previous || alternate.updatedAt > previous.updatedAt))
        previous = alternate
      if (alternate && alias !== pointId && !covered.has(alias))
        remove.add(alias)
    }
    const status = point.category === 'shrine' && conflicting.has(pointId)
      ? 'incomplete'
      : progress.completion[pointId] ?? previous?.status
    upsert.push({
      ...previous,
      profileId,
      pointId,
      status,
      discovered: discovery.get(pointId) ?? previous?.discovered,
      updatedAt: syncedAt,
      completedAt: status === 'complete' ? previous?.status === 'complete' ? previous.completedAt ?? previous.updatedAt : syncedAt : undefined,
    })
  }
  return { upsert, remove: [...remove], conflicts, coveredCount: [...covered].filter(id => points.has(id)).length }
}
