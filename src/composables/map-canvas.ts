import type * as L from 'leaflet'
import type { InjectionKey, Ref, ShallowRef } from 'vue'
import { inject } from 'vue'

export interface MapCanvasContext {
  map: ShallowRef<L.Map | undefined>
  host: Ref<HTMLElement | undefined>
  invalidate: () => void
  updatePanBounds: () => void
  setHasPathControls: (open: boolean) => void
}

export const MAP_CANVAS_KEY: InjectionKey<MapCanvasContext> = Symbol('map-canvas')

export function useMapCanvas() {
  const context = inject(MAP_CANVAS_KEY)
  if (!context)
    throw new Error('useMapCanvas must be called inside MapCanvas')
  return context
}
