import type { CatalogPoint, PointAnnotation } from './game'
import type { ZeldaNotesMappedProgress } from './zelda-notes'

/** Replace only comparable official records, including their legacy aliases. */
export function planZeldaNotesSync(progress: ZeldaNotesMappedProgress, catalog: CatalogPoint[], annotations: PointAnnotation[], profileId: string, syncedAt: string) {
  const points = new Map(catalog.map(point => [point.id, point]))
  const existing = new Map(annotations.filter(record => record.profileId === profileId).map(record => [record.pointId, record]))
  const upsert: PointAnnotation[] = []
  const remove = new Set<string>()
  for (const [pointId, status] of Object.entries(progress.completion)) {
    const point = points.get(pointId)
    if (!point)
      continue
    let previous = existing.get(pointId)
    for (const alias of point.alternateIds ?? []) {
      const alternate = existing.get(alias)
      if (alternate && (!previous || alternate.updatedAt > previous.updatedAt))
        previous = alternate
      if (alternate && alias !== pointId && !progress.completion[alias])
        remove.add(alias)
    }
    upsert.push({
      profileId,
      pointId,
      status,
      updatedAt: syncedAt,
      completedAt: status === 'complete' ? previous?.status === 'complete' ? previous.completedAt ?? previous.updatedAt : syncedAt : undefined,
    })
  }
  return { upsert, remove: [...remove] }
}
