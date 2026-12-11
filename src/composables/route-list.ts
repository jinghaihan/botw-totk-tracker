import type { Ref } from 'vue'
import type { CatalogPoint } from '@/domain/game'
import { useMeasuredList } from './measured-list'

export function useRouteList(element: Ref<HTMLElement | undefined>, points: () => CatalogPoint[], compact: () => boolean) {
  return useMeasuredList(element, points, point => compact() ? point.interior ? 65 : 53 : point.interior ? 61 : 51, { gap: 3, padding: 8 })
}
