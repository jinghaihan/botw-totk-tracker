import type { TaksaruItem } from './taksaru'
import type { CatalogPoint } from '@/domain/game'
import data from './totk.json'

export const totkRoute = { ...data, items: data.items as TaksaruItem[] }
const byId = new Map(totkRoute.items.map(item => [item.pointId, item]))
const chapters = new Map(totkRoute.chapters.map(chapter => [chapter.id, chapter]))

export function totkRouteCatalog(catalog: CatalogPoint[]) {
  return catalog.map((point) => {
    const item = byId.get(point.id)
    const chapter = item && chapters.get(item.chapter)
    return chapter && point.category !== 'korok'
      ? { ...point, guide: `${totkRoute.source}/${chapter.slug}` }
      : point
  })
}
