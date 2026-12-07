import type { RouteItem } from './objectives'
import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint, PointAnnotation } from '@/domain/game'
import data from './taksaru.json'

export interface TaksaruItem extends RouteItem {
  id?: string
  chapter: number
  reference: string
  korok?: number
  phase?: 'accept' | 'complete'
  scope?: 'shrine'
  warpFrom?: string
  note?: string
  region?: string
}

export interface RouteArticleGuide {
  url: string
  chapter: number
  scope?: 'shrine'
  phase?: 'accept' | 'complete'
  korok?: number
  note?: string
  warpFrom?: string
  warpName?: string
}

export const taksaru = { ...data, items: data.items as TaksaruItem[] }
const byId = new Map(taksaru.items.map(item => [item.id ?? item.pointId, item]))

export function taksaruArticleGuide(id?: string): RouteArticleGuide | undefined {
  const item = id ? byId.get(id) : undefined
  const chapter = taksaru.chapters.find(chapter => chapter.id === item?.chapter)
  if (!item || !chapter)
    return undefined
  return { ...item, url: `${taksaru.source}/${chapter.slug}` }
}

// Acceptance is a route visit, with a separate annotation from quest completion.
export function taksaruCatalog(catalog: CatalogPoint[]) {
  const byId = new Map(catalog.map(point => [point.id, point]))
  const stages = taksaru.items.flatMap((item) => {
    const point = byId.get(item.pointId)
    return item.id && point ? [{ ...point, id: item.id, region: item.region ?? point.region, guide: taksaruArticleGuide(item.id)?.url, key: undefined, alternateIds: undefined, alternateKeys: undefined, rule: 'manual' as const }] : []
  })
  const regions = new Map(taksaru.items.filter(item => !item.id && item.region).map(item => [item.pointId, item.region]))
  return [...catalog.map(point => ({ ...point, region: regions.get(point.id) ?? point.region, guide: taksaruArticleGuide(point.id)?.url ?? point.guide })), ...stages]
}

export function taksaruRouteItems() {
  return taksaru.items.map(item => ({ ...item, pointId: item.id ?? item.pointId }))
}

export function taksaruRows(points: CatalogPoint[], catalogRows: ProgressRow[], annotations: PointAnnotation[]): ProgressRow[] {
  const rows = new Map(catalogRows.map(row => [row.point.id, row]))
  const records = new Map(annotations.map(record => [record.pointId, record]))
  return points.map((point) => {
    const item = byId.get(point.id)!
    const original = rows.get(item.pointId)!
    if (!item.id)
      return { ...original, point }
    const annotation = records.get(item.id)
    // A finished quest also establishes that its earlier acceptance happened.
    const automatic = original.status === 'complete' ? 'complete' as const : undefined
    return { point, annotation, automatic, status: annotation?.status ?? automatic ?? 'incomplete' }
  })
}

export function taksaruApproach(id: string, catalog: Map<string, CatalogPoint>): [number, number][] {
  const item = byId.get(id)
  const at = item?.warpFrom ? catalog.get(item.warpFrom)?.at : undefined
  return at ? [at] : []
}
