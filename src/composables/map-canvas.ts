import type * as L from 'leaflet'
import type { InjectionKey, Ref, ShallowRef } from 'vue'
import { inject, onScopeDispose } from 'vue'

export interface MapCanvasContext {
  map: ShallowRef<L.Map | undefined>
  host: Ref<HTMLElement | undefined>
  layerHost: Ref<HTMLElement | undefined>
  invalidate: () => void
  updatePanBounds: () => void
  setHasPathControls: (owner: symbol, open: boolean) => void
}

export const MAP_CANVAS_KEY: InjectionKey<MapCanvasContext> = Symbol('map-canvas')

export function useMapCanvas() {
  const context = inject(MAP_CANVAS_KEY)
  if (!context)
    throw new Error('useMapCanvas must be called inside MapCanvas')
  const controlsOwner = Symbol('map-controls-owner')
  onScopeDispose(() => context.setHasPathControls(controlsOwner, false))
  return {
    ...context,
    setHasPathControls(open: boolean) {
      context.setHasPathControls(controlsOwner, open)
    },
  }
}
