import type { Ref } from 'vue'
import type { CatalogPoint } from '@/domain/game'
import { useMeasuredList } from './measured-list'

export function useRouteList(element: Ref<HTMLElement | undefined>, points: () => CatalogPoint[], compact: () => boolean) {
  return useMeasuredList(element, points, point => compact() ? 53 : point.interior || (point.category === 'korok' && point.detail) ? 61 : 51, { gap: 3, padding: 8 })
}
