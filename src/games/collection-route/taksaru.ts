import type { RouteItem } from './objectives'
import type { ProgressRow } from '@/domain/exploration'
import type { CatalogPoint } from '@/domain/game'
import data from './taksaru.json'

export interface TaksaruItem extends RouteItem {
  chapter: number
  reference: string
  korok?: number
  phase?: 'accept'
  scope?: 'shrine' | 'divine-beast' | 'final-trial' | 'cave'
  guide?: string
  warpFrom?: string
  note?: string
  region?: string
}

export interface RouteArticleGuide {
  url: string
  chapter: number
  scope?: 'shrine' | 'divine-beast' | 'final-trial' | 'cave'
  phase?: 'accept'
  korok?: number
  note?: string
  warpFrom?: string
  warpName?: string
}

export const taksaru = { ...data, items: data.items as TaksaruItem[] }
const byId = new Map(taksaru.items.map(item => [item.pointId, item]))
const chaptersById = new Map(taksaru.chapters.map(chapter => [chapter.id, chapter]))

export function taksaruArticleGuide(id?: string): RouteArticleGuide | undefined {
  const item = id ? byId.get(id) : undefined
  const chapter = item ? chaptersById.get(item.chapter) : undefined
  if (!item || !chapter)
    return undefined
  return { ...item, url: item.guide ?? `${taksaru.source}/${chapter.slug}` }
}

export function taksaruCatalog(catalog: CatalogPoint[]) {
  const regions = new Map(taksaru.items.filter(item => item.region).map(item => [item.pointId, item.region]))
  return catalog.map(point => ({
    ...point,
    region: regions.get(point.id) ?? point.region,
    guide: point.category === 'korok' ? point.guide : taksaruArticleGuide(point.id)?.url ?? point.guide,
  }))
}

export function taksaruRouteItems() {
  return taksaru.items
}

export function taksaruRows(points: CatalogPoint[], catalogRows: ProgressRow[]): ProgressRow[] {
  const rows = new Map(catalogRows.map(row => [row.point.id, row]))
  return points.map(point => ({ ...rows.get(point.id)!, point }))
}

export function taksaruApproach(id: string, catalog: Map<string, CatalogPoint>): [number, number][] {
  const item = byId.get(id)
  const at = item?.warpFrom ? catalog.get(item.warpFrom)?.at : undefined
  return at ? [at] : []
}
