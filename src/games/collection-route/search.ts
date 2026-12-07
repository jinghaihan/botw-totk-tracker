import type { CatalogPoint } from '@/domain/game'

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().trim()

export function routeSearchIndex(points: CatalogPoint[]) {
  return points.map((point) => {
    return normalize([point.name, point.id, ...(point.aliases ?? []), point.detail, point.regionLabel ?? point.region].filter(Boolean).join(' '))
  })
}

export function searchRoute(index: string[], query: string) {
  const text = normalize(query)
  if (/^#?\d+$/.test(text)) {
    const step = Number(text.replace('#', ''))
    return step >= 1 && step <= index.length ? [step - 1] : []
  }
  const terms = text.split(/\s+/).filter(Boolean)
  return index.flatMap((entry, position) => terms.every(term => entry.includes(term)) ? [position] : [])
}
