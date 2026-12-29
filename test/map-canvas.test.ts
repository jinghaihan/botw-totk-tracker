import { describe, expect, it } from 'vitest'
import { createRenderer, defineComponent, h, nextTick, provide, ref, shallowRef, watch } from 'vue'
import { MAP_CANVAS_KEY, useMapCanvas } from '../src/composables/map-canvas'

// Exercise component scopes and Vue's switch ordering without a browser map.
const renderer = createRenderer<object, object>({
  patchProp() {},
  insert() {},
  remove() {},
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  setText() {},
  setElementText() {},
  parentNode: () => null,
  nextSibling: () => null,
})

describe('shared map controls', () => {
  it('keeps the active player clearance when an inactive mode releases its controls', async () => {
    const active = ref('route')
    const mounted = ref(true)
    const owners = new Set<symbol>()
    const context = {
      map: shallowRef(),
      host: ref<HTMLElement>(),
      layerHost: ref<HTMLElement>(),
      invalidate() {},
      updatePanBounds() {},
      setHasPathControls(owner: symbol, open: boolean) {
        if (open)
          owners.add(owner)
        else
          owners.delete(owner)
      },
    }
    const mode = (name: string) => defineComponent({
      setup() {
        const canvas = useMapCanvas()
        watch(active, value => canvas.setHasPathControls(value === name), { immediate: true })
        return () => null
      },
    })
    const Explorer = mode('map')
    const Route = mode('route')
    const app = renderer.createApp(defineComponent({
      setup() {
        provide(MAP_CANVAS_KEY, context)
        return () => h('section', [h(Explorer), mounted.value ? h(Route) : null])
      },
    }))
    app.mount({})
    try {
      expect(owners.size).toBe(1)
      const routeOwner = [...owners][0]
      active.value = 'map'
      await nextTick()
      expect(owners.size).toBe(1)
      expect(owners.has(routeOwner)).toBe(false)
      mounted.value = false
      await nextTick()
      expect(owners.size).toBe(1)
      active.value = 'materials'
      await nextTick()
      expect(owners.size).toBe(0)
      active.value = 'map'
      await nextTick()
      expect(owners.size).toBe(1)
    }
    finally {
      app.unmount()
    }
    expect(owners.size).toBe(0)
  })
})
